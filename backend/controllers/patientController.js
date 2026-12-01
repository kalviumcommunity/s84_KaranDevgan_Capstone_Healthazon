import asyncHandler from "express-async-handler";
import Appointment from "../models/Appointment.js";
import Report from "../models/Report.js";
import {
  BookingError,
  confirmAppointmentBooking,
} from "../services/bookingService.js";

export const bookAppointment = asyncHandler(async (req, res) => {
  try {
    const { doctorId, doctor, date, time, issue, reports, prescription } = req.body;
    const appointment = await confirmAppointmentBooking({
      patientId: req.user._id,
      doctorId: doctorId || doctor,
      date,
      time,
      issue: issue || "General consultation",
      reports,
      prescription,
    });
    res.status(201).json(appointment);
  } catch (err) {
    if (err instanceof BookingError) {
      return res.status(err.status).json({
        message: err.message,
        code: err.code,
        ...err.meta,
      });
    }
    throw err;
  }
});

export const getPatientAppointments = asyncHandler(async (req, res) => {
  const appointments = await Appointment.find({
    patient: req.user._id,
  })
    .populate("doctor", "name specialization availableTimings")
    .sort({ date: -1, createdAt: -1 })
    .lean();
  res.json(appointments);
});

export const getPatientReports = asyncHandler(async (req, res) => {
  const reports = await Report.find({ patient: req.user._id })
    .sort({ createdAt: -1 })
    .lean();
  res.json(reports);
});
