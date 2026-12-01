import express from "express";
import {
  bookAppointment,
  getPatientAppointments,
  getDoctorAppointments,
  updateAppointmentStatus,
  cancelAppointment,
  getSlotAvailability,
  holdSlot,
  releaseHold,
} from "../controllers/appointmentController.js";
import { protect } from "../middleware/authMiddleware.js";
import { restrictTo } from "../middleware/roleMiddleware.js";

const router = express.Router();

router.get("/slots", protect, getSlotAvailability);
router.post("/slots/hold", protect, restrictTo("patient"), holdSlot);
router.delete("/slots/hold", protect, restrictTo("patient"), releaseHold);
router.post("/new", protect, restrictTo("patient"), bookAppointment);
router.get("/patient", protect, restrictTo("patient"), getPatientAppointments);
router.get("/doctor", protect, restrictTo("doctor"), getDoctorAppointments);
router.put(
  "/:id/status",
  protect,
  restrictTo("doctor"),
  updateAppointmentStatus
);
router.put("/:id/cancel", protect, cancelAppointment);
router.delete("/:id", protect, cancelAppointment);

export default router;
