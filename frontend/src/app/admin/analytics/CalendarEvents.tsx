"use client";

import { useState } from "react";
import ConfirmButton from "@/components/admin/ConfirmButton";
import Messages from "@/components/admin/Messages";
import Field from "@/components/Field";
import Select from "@/components/Select";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { dayText } from "@/lib/menu";
import styles from "../admin.module.css";

type EventType = "EXAM_WEEK" | "SEMESTER_BREAK";

export interface CalendarEvent {
  id: string;
  name: string;
  eventType: EventType;
  startDate: string;
  endDate: string;
}

const TYPES: Record<EventType, string> = {
  EXAM_WEEK: "Exam week",
  SEMESTER_BREAK: "Semester break",
};

export const EVENT_COLORS: Record<EventType, string> = {
  EXAM_WEEK: "#ffe7ad",
  SEMESTER_BREAK: "#cdd3dd",
};

const empty = { name: "", eventType: "EXAM_WEEK", startDate: "", endDate: "" };

const day = (date: string) => dayText(date, { dateStyle: "medium" });

/** Dates that explain a rise or fall in orders. */
export default function CalendarEvents({
  events,
  onChange,
}: {
  events?: CalendarEvent[];
  onChange: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  const [form, setForm] = useState(empty);
  const set = (key: keyof typeof empty) => (value: string) => setForm({ ...form, [key]: value });

  return (
    <section className="box">
      <h2>Exam weeks and breaks</h2>
      <Messages errors={[error]} />
      <div className={styles.two}>
        <form
          className="form content-start"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await api("/analytics/academic-events", "POST", form);
              setForm(empty);
              await onChange();
            });
          }}
        >
          <div className="pair">
            <Field label="Name" required maxLength={255} value={form.name} onChange={set("name")} />
            <Select
              label="Type"
              value={form.eventType}
              onChange={set("eventType")}
              options={TYPES}
            />
            <Field
              label="First day"
              type="date"
              required
              value={form.startDate}
              onChange={set("startDate")}
            />
            <Field
              label="Last day"
              type="date"
              required
              min={form.startDate}
              value={form.endDate}
              onChange={set("endDate")}
            />
          </div>
          <button type="submit" className="go" disabled={busy}>
            Add these dates
          </button>
        </form>
        <div>
          {events?.length === 0 && <p>No dates saved yet.</p>}
          <ul className={styles.rows}>
            {events?.map((event) => (
              <li key={event.id}>
                <span>
                  <b className="block">{event.name}</b>
                  {TYPES[event.eventType]}, {day(event.startDate)} to {day(event.endDate)}
                </span>
                <ConfirmButton
                  question="Yes, delete"
                  label={event.name}
                  disabled={busy}
                  onConfirm={() =>
                    void run(async () => {
                      await api(`/analytics/academic-events/${event.id}`, "DELETE");
                      await onChange();
                    })
                  }
                >
                  Delete
                </ConfirmButton>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
