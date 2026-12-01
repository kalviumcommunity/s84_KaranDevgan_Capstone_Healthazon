import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    date: { type: String, required: true },
    time: { type: String, required: true },
    status: {
      type: String,
      enum: ["pending", "completed", "cancelled", "confirmed"],
      default: "pending",
    },
    issue: { type: String },
    reports: { type: String },
    prescription: { type: String },
    investigations: { type: String },
    diagnosis: { type: String },
    notes: { type: String },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

// Prevent double booking of the same doctor/date/time slot for active appointments
appointmentSchema.index(
  { doctor: 1, date: 1, time: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["pending", "confirmed", "completed"] },
    },
  }
);

// Optimize patient & doctor appointment history queries
appointmentSchema.index({ patient: 1, date: -1, createdAt: -1 });
appointmentSchema.index({ doctor: 1, date: -1, createdAt: -1 });

export default mongoose.model("Appointment", appointmentSchema);
