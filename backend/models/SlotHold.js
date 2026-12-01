import mongoose from "mongoose";

const slotHoldSchema = new mongoose.Schema(
  {
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    time: {
      type: String,
      required: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    holdToken: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Atomic single-holder guarantee per doctor + date + time slot
slotHoldSchema.index({ doctor: 1, date: 1, time: 1 }, { unique: true });

// Automatically reap expired slot holds in MongoDB
slotHoldSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Fast lookup/release of holds owned by a patient
slotHoldSchema.index({ patient: 1, doctor: 1, date: 1 });

export default mongoose.model("SlotHold", slotHoldSchema);
