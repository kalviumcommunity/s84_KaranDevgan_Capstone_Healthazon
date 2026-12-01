import mongoose from "mongoose";

const reportSchema = new mongoose.Schema(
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
    fileUrl: String,
    notes: String,
  },
  { timestamps: true }
);

reportSchema.index({ patient: 1, createdAt: -1 });

export default mongoose.model("Report", reportSchema);
