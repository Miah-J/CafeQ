"use client";

import { useState } from "react";
import Field from "@/components/Field";
import Messages from "@/components/admin/Messages";
import Select from "@/components/Select";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { DEMO } from "@/lib/demo";
import styles from "../admin.module.css";

const ROLES = {
  Cashier: "Cashier",
  ServingStaff: "Serving staff",
  KitchenStaff: "Kitchen staff",
  Admin: "Admin",
};

const empty = {
  fullName: "",
  email: "",
  password: "",
  phoneNumber: "",
  stationNumber: "",
  department: "",
};

export default function Staff() {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState("");
  const [role, setRole] = useState("Cashier");
  const [form, setForm] = useState(empty);

  const field = (key: keyof typeof empty) => ({
    value: form[key],
    onChange: (value: string) => setForm({ ...form, [key]: value }),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setDone("");
    void run(async () => {
      const { fullName, email, password, phoneNumber, stationNumber, department } = form;
      await api("/auth/provision", "POST", {
        fullName,
        email,
        password,
        role,
        ...(phoneNumber && { phoneNumber }),
        ...(role === "Cashier" && { stationNumber }),
        ...(role === "Admin" && { department }),
      });
      setDone(`${fullName} can now sign in.`);
      setForm(empty);
    });
  };

  return (
    <>
      <h1>Add a staff account</h1>
      <Messages done={done} errors={[error]} />
      <div className={`${styles.two} ${styles.side}`}>
        {DEMO ? (
          <p className="notice self-start">Adding accounts is switched off in the demo.</p>
        ) : (
          <form className="box form" onSubmit={submit}>
            <div className="pair">
              <Field label="Full name" required autoComplete="off" {...field("fullName")} />
              <Select label="Role" value={role} onChange={setRole} options={ROLES} />
              <Field label="Email" type="email" required autoComplete="off" {...field("email")} />
              <Field
                label="First password, 6 characters or more"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                {...field("password")}
              />
              <Field label="Phone, optional" type="tel" autoComplete="off" {...field("phoneNumber")} />
              {role === "Cashier" && (
                <Field label="Station number" required {...field("stationNumber")} />
              )}
              {role === "Admin" && <Field label="Department" required {...field("department")} />}
            </div>
            <button type="submit" className="go" disabled={busy}>
              {busy ? "Adding" : "Add the account"}
            </button>
          </form>
        )}
        <section className="box">
          <h2>What each role can do</h2>
          <dl className="grid gap-3 [&_dt]:font-bold">
            <div>
              <dt>Cashier</dt>
              <dd>Sells at the till for cash or M-Pesa.</dd>
            </div>
            <div>
              <dt>Serving staff</dt>
              <dd>Looks up collection codes and hands over dishes.</dd>
            </div>
            <div>
              <dt>Kitchen staff</dt>
              <dd>Sees what to cook and changes portions.</dd>
            </div>
            <div>
              <dt>Admin</dt>
              <dd>Runs menus, refunds, reports and staff accounts.</dd>
            </div>
          </dl>
        </section>
      </div>
    </>
  );
}
