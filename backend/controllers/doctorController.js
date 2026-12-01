import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import User from "../models/User.js";

const DOCTOR_PUBLIC_FIELDS =
  "name email role specialization experience bio isApproved contact address availableTimings";

export const getAllApprovedDoctors = asyncHandler(async (req, res) => {
  const filter = { role: "doctor" };
  if (req.query.specialization) {
    filter.specialization = req.query.specialization;
  }

  const doctors = await User.find(filter)
    .select(DOCTOR_PUBLIC_FIELDS)
    .sort({ name: 1 })
    .lean();
  res.status(200).json(doctors);
});

export const getDoctorSelfInfo = asyncHandler(async (req, res) => {
  const doctor = await User.findById(req.user._id)
    .select("-password -resetPasswordToken -resetPasswordExpires")
    .lean();
  res.status(200).json(doctor);
});

export const getDoctorById = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ message: "Doctor not found" });
  }

  const doctor = await User.findOne({
    _id: req.params.id,
    role: "doctor",
  })
    .select(DOCTOR_PUBLIC_FIELDS)
    .lean();

  if (!doctor) {
    return res.status(404).json({ message: "Doctor not found" });
  }

  res.status(200).json(doctor);
});

export const updateDoctorProfile = asyncHandler(async (req, res) => {
  const doctor = await User.findById(req.user._id);

  if (!doctor) {
    res.status(404);
    throw new Error("Doctor not found");
  }

  doctor.name = req.body.name || doctor.name;
  doctor.email = req.body.email || doctor.email;
  doctor.specialization =
    req.body.specialization !== undefined
      ? req.body.specialization
      : doctor.specialization;
  doctor.experience =
    req.body.experience !== undefined ? req.body.experience : doctor.experience;
  doctor.bio = req.body.bio !== undefined ? req.body.bio : doctor.bio;
  doctor.contact =
    req.body.contact !== undefined ? req.body.contact : doctor.contact;
  doctor.address =
    req.body.address !== undefined ? req.body.address : doctor.address;
  doctor.availableTimings =
    req.body.availableTimings !== undefined
      ? req.body.availableTimings
      : doctor.availableTimings;

  const updated = await doctor.save();

  res.status(200).json({
    message: "Profile updated successfully",
    doctor: {
      _id: updated._id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      specialization: updated.specialization,
      experience: updated.experience,
      bio: updated.bio,
      isApproved: updated.isApproved,
      contact: updated.contact,
      address: updated.address,
      availableTimings: updated.availableTimings,
    },
  });
});

export const updateDoctorStatus = asyncHandler(async (req, res) => {
  const { doctorId, isApproved } = req.body;
  if (!doctorId || !mongoose.Types.ObjectId.isValid(doctorId)) {
    return res.status(400).json({ message: "Valid doctorId is required" });
  }

  const doctor = await User.findOneAndUpdate(
    { _id: doctorId, role: "doctor" },
    { $set: { isApproved: Boolean(isApproved) } },
    { new: true }
  )
    .select("-password -resetPasswordToken -resetPasswordExpires")
    .lean();

  if (!doctor) {
    return res.status(404).json({ message: "Doctor not found" });
  }

  res.status(200).json({
    message: `Doctor ${isApproved ? "approved" : "disapproved"} successfully`,
    doctor,
  });
});
