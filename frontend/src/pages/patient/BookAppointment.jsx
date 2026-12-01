import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import {
  FaCalendarAlt,
  FaClock,
  FaUserMd,
  FaFileMedical,
  FaStethoscope,
  FaCheck,
  FaArrowLeft,
  FaSearch,
  FaFilter,
  FaLock,
  FaSyncAlt,
} from "react-icons/fa";
import { MdHealthAndSafety } from "react-icons/md";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { showToast } from "../../utils/toast";
import { formatDoctorName } from "../../utils/doctorUtils";
import API from "../../services/api";
import "../../styles/BookAppointment.css";

const DEFAULT_TIME_SLOTS = [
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

const formatCountdown = (seconds) => {
  const safe = Math.max(0, seconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
};

function BookAppointment() {
  const [selectedDoctorId, setSelectedDoctorId] = useState("");
  const [appointmentDate, setAppointmentDate] = useState("");
  const [appointmentTime, setAppointmentTime] = useState("");
  const [issue, setIssue] = useState("");
  const [reports, setReports] = useState("");
  const [prescription, setPrescription] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSpecialty, setSelectedSpecialty] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [filteredDoctors, setFilteredDoctors] = useState([]);

  // BookMyShow/District-style slot locking state
  const [slotStatuses, setSlotStatuses] = useState(
    DEFAULT_TIME_SLOTS.map((time) => ({ time, status: "available" }))
  );
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [holdingSlotTime, setHoldingSlotTime] = useState("");
  const [activeHold, setActiveHold] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const activeHoldRef = useRef(null);
  const bookingCompletedRef = useRef(false);

  const { token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const bookingState = useMemo(() => location.state || {}, [location.state]);
  const rescheduleId =
    bookingState.rescheduleFromId || bookingState.rescheduleFrom || "";

  const selectedDoctor = useMemo(
    () => doctors.find((doctor) => doctor._id === selectedDoctorId) || null,
    [doctors, selectedDoctorId]
  );

  useEffect(() => {
    activeHoldRef.current = activeHold;
  }, [activeHold]);

  useEffect(() => {
    const fetchDoctors = async () => {
      try {
        const res = await API.get("/doctor");
        setDoctors(res.data);
        setFilteredDoctors(res.data);
      } catch {
        showToast.error("Failed to load doctors");
      }
    };
    fetchDoctors();
  }, []);

  useEffect(() => {
    if (!bookingState) return;

    const incomingDoctorId =
      bookingState.doctorId ||
      bookingState.selectedDoctor ||
      bookingState.doctor?._id ||
      "";

    if (incomingDoctorId) {
      setSelectedDoctorId(incomingDoctorId);
    }

    if (bookingState.appointmentDate) {
      setAppointmentDate(bookingState.appointmentDate);
    }

    if (bookingState.appointmentTime) {
      setAppointmentTime(bookingState.appointmentTime);
    }

    if (bookingState.issue) {
      setIssue(bookingState.issue);
    }

    if (bookingState.reports) {
      setReports(bookingState.reports);
    }

    if (bookingState.prescription) {
      setPrescription(bookingState.prescription);
    }
  }, [bookingState]);

  useEffect(() => {
    let filtered = doctors;

    if (searchTerm) {
      filtered = filtered.filter(
        (doctor) =>
          doctor.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          doctor.specialization
            ?.toLowerCase()
            .includes(searchTerm.toLowerCase())
      );
    }

    if (selectedSpecialty) {
      filtered = filtered.filter(
        (doctor) => doctor.specialization === selectedSpecialty
      );
    }

    setFilteredDoctors(filtered);
  }, [searchTerm, selectedSpecialty, doctors]);

  const releaseCurrentHold = useCallback(
    async (holdToRelease = activeHoldRef.current) => {
      if (!token || !holdToRelease) return;
      try {
        await API.delete("/appointment/slots/hold", {
          headers: { Authorization: `Bearer ${token}` },
          data: { holdToken: holdToRelease.holdToken },
        });
      } catch {
        // Ignore cleanup errors if hold already expired or was released
      }
    },
    [token]
  );

  const fetchLiveSlots = useCallback(
    async ({ silent = false } = {}) => {
      if (!token || !selectedDoctorId || !appointmentDate) {
        setSlotStatuses(
          DEFAULT_TIME_SLOTS.map((time) => ({ time, status: "available" }))
        );
        return;
      }

      if (!silent) setSlotsLoading(true);
      try {
        const res = await API.get("/appointment/slots", {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            doctorId: selectedDoctorId,
            date: appointmentDate,
            ...(rescheduleId ? { excludeAppointmentId: rescheduleId } : {}),
          },
        });

        const slots = res.data?.slots || [];
        setSlotStatuses(slots);

        const myActiveSlot = slots.find((s) => s.status === "held_by_you");
        if (myActiveSlot) {
          setAppointmentTime(myActiveSlot.time);
          setActiveHold({
            doctor: selectedDoctorId,
            date: appointmentDate,
            time: myActiveSlot.time,
            holdToken: myActiveSlot.holdToken,
            expiresAt: myActiveSlot.expiresAt,
          });
        } else if (
          activeHoldRef.current &&
          activeHoldRef.current.doctor === selectedDoctorId &&
          activeHoldRef.current.date === appointmentDate
        ) {
          setActiveHold(null);
          setAppointmentTime((current) =>
            current === activeHoldRef.current?.time ? "" : current
          );
        }
      } catch (err) {
        if (!silent) {
          showToast.error(
            err.response?.data?.message || "Failed to load slot availability"
          );
        }
      } finally {
        if (!silent) setSlotsLoading(false);
      }
    },
    [token, selectedDoctorId, appointmentDate, rescheduleId]
  );

  useEffect(() => {
    fetchLiveSlots();

    if (!selectedDoctorId || !appointmentDate) return;
    const pollId = window.setInterval(() => {
      fetchLiveSlots({ silent: true });
    }, 10000);

    return () => window.clearInterval(pollId);
  }, [selectedDoctorId, appointmentDate, fetchLiveSlots]);

  // Countdown timer for active slot hold
  useEffect(() => {
    if (!activeHold?.expiresAt) {
      setSecondsLeft(0);
      return;
    }

    const updateTimer = () => {
      const remaining = Math.ceil(
        (new Date(activeHold.expiresAt).getTime() - Date.now()) / 1000
      );
      if (remaining <= 0) {
        setSecondsLeft(0);
        setActiveHold(null);
        setAppointmentTime("");
        showToast.info(
          "Your temporary slot reservation expired. Please choose a slot again."
        );
        fetchLiveSlots({ silent: true });
        return false;
      }
      setSecondsLeft(remaining);
      return true;
    };

    if (!updateTimer()) return;
    const timerId = window.setInterval(() => {
      if (!updateTimer()) {
        window.clearInterval(timerId);
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [activeHold, fetchLiveSlots]);

  // Release any active hold when leaving the booking page without submitting
  useEffect(() => {
    return () => {
      if (!bookingCompletedRef.current && activeHoldRef.current) {
        releaseCurrentHold(activeHoldRef.current);
      }
    };
  }, [releaseCurrentHold]);

  const handleSelectDoctor = async (doctorId) => {
    if (doctorId === selectedDoctorId) return;
    if (activeHoldRef.current) {
      await releaseCurrentHold(activeHoldRef.current);
      setActiveHold(null);
      setAppointmentTime("");
    }
    setSelectedDoctorId(doctorId);
  };

  const handleDateChange = async (newDate) => {
    if (activeHoldRef.current && activeHoldRef.current.date !== newDate) {
      await releaseCurrentHold(activeHoldRef.current);
      setActiveHold(null);
      setAppointmentTime("");
    }
    setAppointmentDate(newDate);
  };

  const handleSlotSelect = async (slot) => {
    if (!selectedDoctorId || !appointmentDate) {
      showToast.error("Please select a doctor and appointment date first");
      return;
    }

    if (slot.status === "booked" || slot.status === "held") {
      return;
    }

    // Clicking the slot already held by this user releases the hold
    if (slot.status === "held_by_you" && activeHold?.time === slot.time) {
      await releaseCurrentHold(activeHold);
      setActiveHold(null);
      setAppointmentTime("");
      await fetchLiveSlots({ silent: true });
      return;
    }

    setHoldingSlotTime(slot.time);
    try {
      const res = await API.post(
        "/appointment/slots/hold",
        {
          doctor: selectedDoctorId,
          date: appointmentDate,
          time: slot.time,
          rescheduleFrom: rescheduleId || null,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const hold = res.data?.hold;
      setActiveHold(hold);
      setAppointmentTime(slot.time);
      await fetchLiveSlots({ silent: true });
    } catch (err) {
      showToast.error(
        err.response?.data?.message ||
          "This slot was just reserved or booked by another patient."
      );
      await fetchLiveSlots({ silent: true });
    } finally {
      setHoldingSlotTime("");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!selectedDoctorId) {
      showToast.error("Please select a doctor");
      return;
    }

    if (!appointmentTime) {
      showToast.error("Please select an available time slot");
      return;
    }

    setIsLoading(true);

    try {
      const config = {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      };

      const data = {
        doctor: selectedDoctorId,
        date: appointmentDate,
        time: appointmentTime,
        issue,
        reports,
        prescription,
        rescheduleFrom: rescheduleId || null,
      };

      await API.post("/appointment/new", data, config);

      bookingCompletedRef.current = true;
      setActiveHold(null);

      showToast.success(
        bookingState.rescheduleFromId
          ? "Appointment rescheduled successfully!"
          : "Appointment booked successfully!"
      );
      navigate("/patient/appointments");
    } catch (err) {
      console.error("Failed to book appointment", err);
      showToast.error(err.response?.data?.message || "Booking failed");
      if (err.response?.status === 409) {
        setActiveHold(null);
        setAppointmentTime("");
        fetchLiveSlots({ silent: true });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const specialties = [
    ...new Set(doctors.map((doc) => doc.specialization).filter(Boolean)),
  ];

  const getMinDate = () => {
    const today = new Date();
    return today.toISOString().split("T")[0];
  };

  return (
    <div className="book-appointment">
      {/* Header */}
      <motion.div
        className="booking-header"
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
      >
        <button className="back-btn" onClick={() => navigate(-1)}>
          <FaArrowLeft />
          Back
        </button>
        <div className="header-content">
          <h1>Book an Appointment</h1>
          <p>
            Select a doctor, lock an available time slot in real time, and
            confirm your clinic visit
          </p>
        </div>
      </motion.div>

      <div className="booking-container">
        {selectedDoctor && (
          <motion.div
            className="booking-summary"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
          >
            <div>
              <p className="summary-label">Selected doctor</p>
              <h3>{formatDoctorName(selectedDoctor.name)}</h3>
              <p className="summary-meta">
                {selectedDoctor.specialization || "General Physician"}
              </p>
            </div>
            <button
              type="button"
              className="summary-link"
              onClick={() => navigate(`/doctors/${selectedDoctor._id}`)}
            >
              View profile
            </button>
          </motion.div>
        )}

        {/* Doctor Selection Section */}
        <motion.div
          className="doctor-selection"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          <div className="section-header">
            <h2>
              <FaUserMd />
              Choose Your Doctor
            </h2>
            <p>Select a healthcare specialist for your appointment</p>
          </div>

          {/* Search and Filter */}
          <div className="search-filters">
            <div className="search-box">
              <FaSearch />
              <input
                type="text"
                placeholder="Search doctors by name or specialty..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="filter-box">
              <FaFilter />
              <select
                value={selectedSpecialty}
                onChange={(e) => setSelectedSpecialty(e.target.value)}
              >
                <option value="">All Specialties</option>
                {specialties.map((specialty) => (
                  <option key={specialty} value={specialty}>
                    {specialty}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Doctor Cards */}
          <div className="doctors-grid">
            {filteredDoctors.length > 0 ? (
              filteredDoctors.map((doctor, index) => (
                <motion.div
                  key={doctor._id}
                  className={`doctor-card ${
                    selectedDoctorId === doctor._id ? "selected" : ""
                  }`}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 0.3 + index * 0.05 }}
                  whileHover={{ y: -5, scale: 1.02 }}
                  onClick={() => handleSelectDoctor(doctor._id)}
                >
                  <div className="doctor-avatar">
                    <FaUserMd />
                  </div>
                  <div className="doctor-info">
                    <h3>{formatDoctorName(doctor.name)}</h3>
                    <p className="specialty">
                      {doctor.specialization || "General Physician"}
                    </p>
                    <p className="experience">
                      {doctor.experience || "5+ years"} experience
                    </p>
                  </div>
                  {selectedDoctorId === doctor._id && (
                    <div className="selected-indicator">
                      <FaCheck />
                    </div>
                  )}
                </motion.div>
              ))
            ) : (
              <div className="no-doctors">
                <FaUserMd />
                <h3>No doctors found</h3>
                <p>Try adjusting your search criteria</p>
              </div>
            )}
          </div>
        </motion.div>

        {/* Appointment Details Form */}
        <motion.div
          className="appointment-form"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
        >
          <div className="section-header">
            <h2>
              <FaCalendarAlt />
              Appointment Details
            </h2>
            <p>
              Pick a date and lock an available slot exclusively while you
              complete booking
            </p>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              {/* Date Selection */}
              <div className="form-group full-width">
                <label>
                  <FaCalendarAlt />
                  Appointment Date
                </label>
                <input
                  type="date"
                  value={appointmentDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  min={getMinDate()}
                  required
                />
              </div>

              {/* Live Time Slot Grid */}
              <div className="form-group full-width">
                <div className="slot-section-header">
                  <label>
                    <FaClock />
                    Select Available Time Slot
                  </label>
                  {selectedDoctorId && appointmentDate && (
                    <button
                      type="button"
                      className="refresh-slots-btn"
                      onClick={() => fetchLiveSlots()}
                      disabled={slotsLoading}
                    >
                      <FaSyncAlt className={slotsLoading ? "spin-icon" : ""} />
                      Refresh
                    </button>
                  )}
                </div>

                {!selectedDoctorId || !appointmentDate ? (
                  <div className="slots-placeholder">
                    Select a doctor and appointment date to view live slot
                    availability.
                  </div>
                ) : (
                  <>
                    <div className="slot-legend">
                      <span className="legend-item">
                        <span className="legend-dot available"></span>
                        Available
                      </span>
                      <span className="legend-item">
                        <span className="legend-dot selected"></span>
                        Locked for you
                      </span>
                      <span className="legend-item">
                        <span className="legend-dot held"></span>
                        Held by another
                      </span>
                      <span className="legend-item">
                        <span className="legend-dot booked"></span>
                        Booked
                      </span>
                    </div>

                    {activeHold && secondsLeft > 0 && (
                      <div className="slot-hold-banner">
                        <div className="slot-hold-info">
                          <FaLock />
                          <span>
                            Slot <strong>{activeHold.time}</strong> locked for
                            you &bull;{" "}
                            <strong>{formatCountdown(secondsLeft)}</strong>{" "}
                            remaining
                          </span>
                        </div>
                        <button
                          type="button"
                          className="release-hold-btn"
                          onClick={async () => {
                            await releaseCurrentHold(activeHold);
                            setActiveHold(null);
                            setAppointmentTime("");
                            fetchLiveSlots({ silent: true });
                          }}
                        >
                          Release
                        </button>
                      </div>
                    )}

                    <div className="slots-grid">
                      {slotStatuses.map((slot) => {
                        const isMine =
                          slot.status === "held_by_you" ||
                          (appointmentTime === slot.time &&
                            activeHold?.time === slot.time);
                        const isLockedByOther = slot.status === "held";
                        const isBooked = slot.status === "booked";
                        const isHoldingThis = holdingSlotTime === slot.time;

                        let stateClass = "available";
                        let stateLabel = "Open";
                        if (isBooked) {
                          stateClass = "booked";
                          stateLabel = "Booked";
                        } else if (isLockedByOther) {
                          stateClass = "held";
                          stateLabel = "On Hold";
                        } else if (isMine) {
                          stateClass = "held-by-you";
                          stateLabel = "Locked";
                        }

                        return (
                          <button
                            key={slot.time}
                            type="button"
                            className={`slot-chip ${stateClass}`}
                            disabled={
                              isBooked || isLockedByOther || Boolean(holdingSlotTime)
                            }
                            onClick={() => handleSlotSelect(slot)}
                            title={
                              isBooked
                                ? "Already booked"
                                : isLockedByOther
                                ? "Temporarily held by another patient"
                                : isMine
                                ? "Locked for you (click to release)"
                                : "Click to lock this slot for 5 minutes"
                            }
                          >
                            <span className="slot-time">
                              {isHoldingThis ? "Locking..." : slot.time}
                            </span>
                            <span className="slot-state">{stateLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Issue Description */}
              <div className="form-group full-width">
                <label>
                  <FaStethoscope />
                  Reason for Visit
                </label>
                <textarea
                  placeholder="Describe your symptoms or reason for appointment..."
                  value={issue}
                  onChange={(e) => setIssue(e.target.value)}
                  rows="4"
                  required
                />
              </div>

              {/* Reports */}
              <div className="form-group full-width">
                <label>
                  <FaFileMedical />
                  Medical Reports (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Enter report file URL or description"
                  value={reports}
                  onChange={(e) => setReports(e.target.value)}
                />
              </div>

              {/* Prescription */}
              <div className="form-group full-width">
                <label>
                  <MdHealthAndSafety />
                  Current Medications (Optional)
                </label>
                <textarea
                  placeholder="List any current medications you're taking..."
                  value={prescription}
                  onChange={(e) => setPrescription(e.target.value)}
                  rows="3"
                />
              </div>
            </div>

            {/* Submit Button */}
            <motion.button
              type="submit"
              className="submit-btn"
              disabled={isLoading || !selectedDoctorId || !appointmentTime}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              {isLoading ? (
                <>
                  <div className="spinner"></div>
                  Booking Appointment...
                </>
              ) : (
                <>
                  <FaCalendarAlt />
                  {bookingState.rescheduleFromId
                    ? "Confirm Reschedule"
                    : "Confirm Appointment"}
                </>
              )}
            </motion.button>
            {bookingState.rescheduleFromId && (
              <p className="reschedule-note">
                You are updating an existing appointment. Save changes to create
                the revised booking in your schedule.
              </p>
            )}
          </form>
        </motion.div>
      </div>
    </div>
  );
}

export default BookAppointment;
