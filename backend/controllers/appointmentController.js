import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import {
  acquireSlotHold,
  BookingError,
  confirmAppointmentBooking,
  getDoctorSlotsForDate,
  releaseSlotHold,
} from "../services/bookingService.js";

const handleBookingError = (res, err) => {
  if (err instanceof BookingError) {
    return res.status(err.status).json({
      message: err.message,
      code: err.code,
      ...err.meta,
    });
  }
  console.error("Appointment Error:", err);
  return res.status(500).json({ message: "Server error processing appointment request", error: err.message });
};

export const getSlotAvailability = async (req, res) => {
  try {
    const { doctorId, date, excludeAppointmentId } = req.query;
    const data = await getDoctorSlotsForDate({
      doctorId,
      date,
      currentPatientId: req.user?._id || null,
      excludeAppointmentId: excludeAppointmentId || null,
    });
    res.status(200).json(data);
  } catch (err) {
    handleBookingError(res, err);
  }
};

export const holdSlot = async (req, res) => {
  try {
    const { doctor, date, time, rescheduleFrom } = req.body;
    const hold = await acquireSlotHold({
      doctorId: doctor,
      date,
      time,
      patientId: req.user._id,
      excludeAppointmentId: rescheduleFrom || null,
    });
    res.status(200).json({
      message: "Slot temporarily reserved for you",
      hold,
    });
  } catch (err) {
    handleBookingError(res, err);
  }
};

export const releaseHold = async (req, res) => {
  try {
    const source = req.body && Object.keys(req.body).length > 0 ? req.body : req.query;
    const result = await releaseSlotHold({
      patientId: req.user._id,
      doctorId: source.doctor || source.doctorId || null,
      date: source.date || null,
      time: source.time || null,
      holdToken: source.holdToken || null,
    });
    res.status(200).json({
      message: "Slot hold released",
      ...result,
    });
  } catch (err) {
    handleBookingError(res, err);
  }
};

export const bookAppointment = async (req, res) => {
  try {
    const { doctor, date, time, issue, reports, prescription, rescheduleFrom } = req.body;
    const appointment = await confirmAppointmentBooking({
      patientId: req.user._id,
      doctorId: doctor,
      date,
      time,
      issue,
      reports,
      prescription,
      rescheduleFrom: rescheduleFrom || null,
    });

    res.status(201).json({ message: "Appointment booked", appointment });
  } catch (err) {
    handleBookingError(res, err);
  }
};

export const getPatientAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({ patient: req.user._id })
      .populate("doctor", "name specialization availableTimings experience bio address contact email")
      .sort({ date: -1, createdAt: -1 })
      .lean();
    res.status(200).json(appointments);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

export const getDoctorAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({
      doctor: req.user._id,
    })
      .populate("patient", "name email age gender contact")
      .populate("doctor", "name specialization availableTimings")
      .sort({ date: -1, createdAt: -1 })
      .lean();
    res.status(200).json({ appointments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const updateAppointmentStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid appointment ID" });
    }

    const { status, prescription, investigations, diagnosis, notes } = req.body;
    const appointment = await Appointment.findOne({
      _id: req.params.id,
      doctor: req.user._id,
    });

    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }

    const targetStatus = status?.toLowerCase() || appointment.status;

    // Validate that appointment time has arrived/passed before marking as completed
    if (targetStatus === "completed") {
      const now = new Date();
      const cleanDate = String(appointment.date || "").split("T")[0].trim();
      let apptHours = 0;
      let apptMinutes = 0;

      if (appointment.time && typeof appointment.time === "string") {
        const cleanTime = appointment.time.trim().toLowerCase();
        const isPM = cleanTime.includes("pm");
        const isAM = cleanTime.includes("am");
        const match = cleanTime.match(/(\d{1,2}):(\d{2})/);

        if (match) {
          apptHours = parseInt(match[1], 10);
          apptMinutes = parseInt(match[2], 10);

          if (isPM && apptHours < 12) apptHours += 12;
          if (isAM && apptHours === 12) apptHours = 0;
        }
      }

      const padH = String(apptHours).padStart(2, "0");
      const padM = String(apptMinutes).padStart(2, "0");

      // Construct timezone-aware local datetime (+05:30 IST)
      const isoWithOffset = `${cleanDate}T${padH}:${padM}:00+05:30`;
      const apptDateObj = new Date(isoWithOffset);

      let apptTimePassed = false;
      if (!isNaN(apptDateObj.getTime())) {
        apptTimePassed = now.getTime() >= apptDateObj.getTime();
      } else {
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, "0");
        const day = String(now.getDate()).padStart(2, "0");
        const localTodayStr = `${year}-${month}-${day}`;
        apptTimePassed = cleanDate <= localTodayStr;
      }

      if (!apptTimePassed) {
        return res.status(400).json({
          message: "You can only mark an appointment as completed after its scheduled date and time has passed.",
        });
      }

      appointment.status = "completed";
      appointment.prescription = prescription !== undefined ? prescription : appointment.prescription;
      appointment.investigations = investigations !== undefined ? investigations : appointment.investigations;
      appointment.diagnosis = diagnosis !== undefined ? diagnosis : appointment.diagnosis;
      appointment.notes = notes !== undefined ? notes : appointment.notes;
      appointment.completedAt = new Date();
    } else {
      appointment.status = targetStatus;
    }

    const updated = await appointment.save();
    res.status(200).json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const cancelAppointment = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid appointment ID" });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      $or: [{ patient: req.user._id }, { doctor: req.user._id }],
    });

    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }

    if (appointment.status === "completed") {
      return res.status(400).json({ message: "Completed appointments cannot be cancelled" });
    }

    if (req.method === "DELETE") {
      await Appointment.deleteOne({ _id: appointment._id });
      return res.status(200).json({ message: "Appointment deleted successfully" });
    }

    appointment.status = "cancelled";
    await appointment.save();

    res.status(200).json({
      message: "Appointment cancelled successfully",
      appointment,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
