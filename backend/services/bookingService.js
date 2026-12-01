import crypto from "crypto";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import SlotHold from "../models/SlotHold.js";
import User from "../models/User.js";

export const SLOT_HOLD_DURATION_MS = 5 * 60 * 1000; // 5 minutes (BookMyShow/District-style checkout hold)
export const ACTIVE_APPOINTMENT_STATUSES = ["pending", "confirmed", "completed"];
export const DEFAULT_TIME_SLOTS = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
];

export class BookingError extends Error {
  constructor(status, message, code = "BOOKING_ERROR", meta = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.meta = meta;
  }
}

const normalizeDate = (date) => String(date || "").split("T")[0].trim();
const normalizeTime = (time) => String(time || "").trim();

const validateDateAndDoctor = async (doctorId, date) => {
  if (!doctorId || !mongoose.Types.ObjectId.isValid(doctorId)) {
    throw new BookingError(400, "Valid doctor ID is required", "INVALID_DOCTOR");
  }

  const cleanDate = normalizeDate(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new BookingError(400, "Valid appointment date (YYYY-MM-DD) is required", "INVALID_DATE");
  }

  const utcToday = new Date().toISOString().split("T")[0];
  if (cleanDate < utcToday) {
    throw new BookingError(400, "Cannot book or hold slots for a past date", "PAST_DATE");
  }

  const doctorExists = await User.exists({ _id: doctorId, role: "doctor" });
  if (!doctorExists) {
    throw new BookingError(404, "Doctor not found", "DOCTOR_NOT_FOUND");
  }

  return cleanDate;
};

/**
 * Returns live status (available | held | held_by_you | booked) for all slots
 * of a doctor on a given date using indexed lean queries in parallel.
 */
export const getDoctorSlotsForDate = async ({
  doctorId,
  date,
  currentPatientId = null,
  excludeAppointmentId = null,
}) => {
  const cleanDate = await validateDateAndDoctor(doctorId, date);
  const now = new Date();

  const appointmentFilter = {
    doctor: doctorId,
    date: cleanDate,
    status: { $in: ACTIVE_APPOINTMENT_STATUSES },
  };
  if (excludeAppointmentId && mongoose.Types.ObjectId.isValid(excludeAppointmentId)) {
    appointmentFilter._id = { $ne: excludeAppointmentId };
  }

  const [bookedAppointments, activeHolds] = await Promise.all([
    Appointment.find(appointmentFilter).select("time status").lean(),
    SlotHold.find({
      doctor: doctorId,
      date: cleanDate,
      expiresAt: { $gt: now },
    })
      .select("time patient expiresAt holdToken")
      .lean(),
  ]);

  const bookedSet = new Set(bookedAppointments.map((a) => normalizeTime(a.time)));
  const holdMap = new Map(activeHolds.map((h) => [normalizeTime(h.time), h]));

  const slots = DEFAULT_TIME_SLOTS.map((time) => {
    if (bookedSet.has(time)) {
      return {
        time,
        status: "booked",
        expiresAt: null,
        holdToken: null,
      };
    }

    const hold = holdMap.get(time);
    if (hold) {
      const isMine =
        currentPatientId && hold.patient.toString() === currentPatientId.toString();
      return {
        time,
        status: isMine ? "held_by_you" : "held",
        expiresAt: hold.expiresAt,
        holdToken: isMine ? hold.holdToken : null,
      };
    }

    return {
      time,
      status: "available",
      expiresAt: null,
      holdToken: null,
    };
  });

  return {
    doctor: doctorId,
    date: cleanDate,
    holdDurationSeconds: Math.floor(SLOT_HOLD_DURATION_MS / 1000),
    serverTime: now.toISOString(),
    slots,
  };
};

/**
 * Atomically acquires (or renews) a temporary exclusive lock on (doctor, date, time).
 * Prevents two concurrent users from reserving or booking the same slot simultaneously.
 */
export const acquireSlotHold = async ({
  doctorId,
  date,
  time,
  patientId,
  excludeAppointmentId = null,
}) => {
  const cleanDate = await validateDateAndDoctor(doctorId, date);
  const cleanTime = normalizeTime(time);

  if (!cleanTime) {
    throw new BookingError(400, "Appointment time slot is required", "INVALID_TIME");
  }

  const appointmentFilter = {
    doctor: doctorId,
    date: cleanDate,
    time: cleanTime,
    status: { $in: ACTIVE_APPOINTMENT_STATUSES },
  };
  if (excludeAppointmentId && mongoose.Types.ObjectId.isValid(excludeAppointmentId)) {
    appointmentFilter._id = { $ne: excludeAppointmentId };
  }

  const alreadyBooked = await Appointment.exists(appointmentFilter);
  if (alreadyBooked) {
    throw new BookingError(409, "This time slot is already booked.", "SLOT_BOOKED");
  }

  // Release any previous hold by the same patient on a different slot for this doctor/date
  await SlotHold.deleteMany({
    patient: patientId,
    doctor: doctorId,
    date: cleanDate,
    time: { $ne: cleanTime },
  });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SLOT_HOLD_DURATION_MS);
  const holdToken = crypto.randomBytes(16).toString("hex");

  try {
    const hold = await SlotHold.findOneAndUpdate(
      {
        doctor: doctorId,
        date: cleanDate,
        time: cleanTime,
        $or: [{ patient: patientId }, { expiresAt: { $lte: now } }],
      },
      {
        $set: {
          patient: patientId,
          holdToken,
          expiresAt,
        },
        $setOnInsert: {
          doctor: doctorId,
          date: cleanDate,
          time: cleanTime,
        },
      },
      {
        upsert: true,
        new: true,
      }
    ).lean();

    return {
      doctor: doctorId,
      date: cleanDate,
      time: cleanTime,
      holdToken: hold.holdToken,
      expiresAt: hold.expiresAt,
      holdDurationSeconds: Math.floor(SLOT_HOLD_DURATION_MS / 1000),
    };
  } catch (err) {
    if (err?.code === 11000) {
      const existingHold = await SlotHold.findOne({
        doctor: doctorId,
        date: cleanDate,
        time: cleanTime,
      })
        .select("expiresAt")
        .lean();

      throw new BookingError(
        409,
        "This slot is currently held by another patient. Please pick another slot or try again shortly.",
        "SLOT_HELD",
        { expiresAt: existingHold?.expiresAt || null }
      );
    }
    throw err;
  }
};

/**
 * Releases a patient's active slot hold when they switch slots or cancel selection.
 */
export const releaseSlotHold = async ({
  patientId,
  doctorId = null,
  date = null,
  time = null,
  holdToken = null,
}) => {
  const filter = { patient: patientId };
  if (holdToken) {
    filter.holdToken = holdToken;
  } else {
    if (doctorId) filter.doctor = doctorId;
    if (date) filter.date = normalizeDate(date);
    if (time) filter.time = normalizeTime(time);
  }

  const result = await SlotHold.deleteMany(filter);
  return { releasedCount: result.deletedCount || 0 };
};

/**
 * Confirms an appointment booking with two-layer protection:
 * 1) Exclusive atomic SlotHold lock (prevents concurrent checkout races)
 * 2) MongoDB partial unique index on Appointment (doctor, date, time)
 */
export const confirmAppointmentBooking = async ({
  patientId,
  doctorId,
  date,
  time,
  issue,
  reports = "",
  prescription = "",
  rescheduleFrom = null,
}) => {
  const cleanIssue = String(issue || "").trim();
  if (!cleanIssue) {
    throw new BookingError(400, "All required fields must be filled", "MISSING_FIELDS");
  }

  let oldAppointment = null;
  if (rescheduleFrom) {
    if (!mongoose.Types.ObjectId.isValid(rescheduleFrom)) {
      throw new BookingError(400, "Invalid appointment ID for rescheduling", "INVALID_RESCHEDULE_ID");
    }
    oldAppointment = await Appointment.findOne({
      _id: rescheduleFrom,
      patient: patientId,
    }).lean();

    if (!oldAppointment) {
      throw new BookingError(404, "Original appointment not found", "APPOINTMENT_NOT_FOUND");
    }
  }

  // Layer 1: Atomically acquire or verify slot hold for this patient
  const hold = await acquireSlotHold({
    doctorId,
    date,
    time,
    patientId,
    excludeAppointmentId: rescheduleFrom,
  });

  // If rescheduling the exact same slot (updating details only), update in place
  if (
    oldAppointment &&
    oldAppointment.doctor.toString() === String(doctorId) &&
    oldAppointment.date === hold.date &&
    oldAppointment.time === hold.time
  ) {
    const updated = await Appointment.findOneAndUpdate(
      { _id: rescheduleFrom, patient: patientId },
      {
        $set: {
          issue: cleanIssue,
          reports: reports || "",
          prescription: prescription || "",
        },
      },
      { new: true }
    ).lean();

    await SlotHold.deleteOne({
      doctor: doctorId,
      date: hold.date,
      time: hold.time,
      patient: patientId,
    });

    return updated;
  }

  // Layer 2: Persist new appointment (enforced by partial unique index on Appointment)
  let createdAppointment;
  try {
    createdAppointment = await Appointment.create({
      patient: patientId,
      doctor: doctorId,
      date: hold.date,
      time: hold.time,
      issue: cleanIssue,
      reports: reports || "",
      prescription: prescription || "",
    });
  } catch (err) {
    // Release hold if booking failed due to duplicate appointment race
    await SlotHold.deleteOne({
      doctor: doctorId,
      date: hold.date,
      time: hold.time,
      patient: patientId,
    });

    if (err?.code === 11000) {
      throw new BookingError(
        409,
        "This time slot was just booked by another patient.",
        "SLOT_BOOKED"
      );
    }
    throw err;
  }

  // Only remove the rescheduled appointment AFTER the new one is safely committed
  if (rescheduleFrom) {
    await Appointment.deleteOne({ _id: rescheduleFrom, patient: patientId });
  }

  // Release the temporary hold now that the confirmed appointment exists
  await SlotHold.deleteOne({
    doctor: doctorId,
    date: hold.date,
    time: hold.time,
    patient: patientId,
  });

  return createdAppointment;
};
