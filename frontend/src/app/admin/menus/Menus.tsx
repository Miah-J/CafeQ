"use client";

import { useState } from "react";
import ConfirmButton from "@/components/admin/ConfirmButton";
import Messages from "@/components/admin/Messages";
import DishPhoto from "@/components/DishPhoto";
import Field from "@/components/Field";
import Loading from "@/components/Loading";
import { useAction } from "@/lib/action";
import { api, useLoad } from "@/lib/api";
import { dayText, inOrder, type Dish, type Menu } from "@/lib/menu";
import { money, plural } from "@/lib/money";
import styles from "../admin.module.css";
import DishForm from "./DishForm";

const longDay = (date: string) =>
  dayText(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function Menus() {
  const { data: menus, error: loadError, loading, reload } = useLoad<Menu[]>("/menus", 5000);
  const { busy, error, run } = useAction();
  const [done, setDone] = useState("");
  const [newDate, setNewDate] = useState("");
  /** The menu whose date is being changed. */
  const [moving, setMoving] = useState<{ id: string; date: string } | null>(null);
  const [editing, setEditing] = useState<{ menuId: string; dish?: Dish } | null>(null);

  const act = (message: string, path: string, method = "POST", body?: unknown) => {
    setDone("");
    return run(async () => {
      await api(path, method, body);
      setDone(message);
      await reload();
    });
  };

  return (
    <>
      <h1>Menus</h1>
      <Messages done={done} errors={[error, loadError]} />
      <form
        className="box flex flex-wrap items-end gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await act("The menu is ready for dishes.", "/menus", "POST", { publishDate: newDate })) {
            setNewDate("");
          }
        }}
      >
        <Field
          className="flex-[0_1_260px]"
          label="Day of the new menu"
          type="date"
          required
          value={newDate}
          onChange={setNewDate}
        />
        <button type="submit" className="go min-h-[52px]!" disabled={busy}>
          Create a menu
        </button>
      </form>

      {loading && <Loading label="Getting the menus" />}
      {menus?.length === 0 && (
        <div className="empty">
          <h2>No menus yet</h2>
          <p>Pick a day above to make the first one.</p>
        </div>
      )}
      {menus?.map((menu) => {
        const day = longDay(menu.publishDate);
        return (
          <section key={menu.id} className="box" aria-label={`Menu for ${day}`}>
            <div className={styles.bar}>
              <div>
                <h2 className="text-2xl">{day}</h2>
                <span className={menu.isActive ? "tag good mt-2" : "tag mt-2 bg-white"}>
                  {menu.isActive ? "On sale now" : "Draft"}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="go alt small"
                  aria-expanded={moving?.id === menu.id}
                  onClick={() =>
                    setMoving(
                      moving?.id === menu.id
                        ? null
                        : { id: menu.id, date: menu.publishDate.slice(0, 10) },
                    )
                  }
                >
                  Change the day
                </button>
                {menu.isActive ? (
                  <ConfirmButton
                    question="Yes, take it off sale"
                    disabled={busy}
                    onConfirm={() =>
                      void act("The menu is off sale.", `/menus/${menu.id}/unpublish`)
                    }
                  >
                    End the menu
                  </ConfirmButton>
                ) : (
                  <>
                    <ConfirmButton
                      question="Yes, delete it"
                      disabled={busy}
                      onConfirm={() =>
                        void act("The menu is deleted.", `/menus/${menu.id}`, "DELETE")
                      }
                    >
                      Delete
                    </ConfirmButton>
                    <button
                      type="button"
                      className="go small"
                      disabled={busy}
                      onClick={() => void act("The menu is on sale.", `/menus/${menu.id}/publish`)}
                    >
                      Publish
                    </button>
                  </>
                )}
              </div>
            </div>

            {moving?.id === menu.id && (
              <form
                className="mt-4 flex flex-wrap items-end gap-3"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (
                    await act("The day is changed.", `/menus/${menu.id}`, "PATCH", {
                      publishDate: moving.date,
                    })
                  ) {
                    setMoving(null);
                  }
                }}
              >
                <Field
                  className="flex-[0_1_260px]"
                  label="New day"
                  type="date"
                  required
                  value={moving.date}
                  onChange={(date) => setMoving({ ...moving, date })}
                />
                <button type="submit" className="go min-h-[52px]!" disabled={busy}>
                  Save
                </button>
              </form>
            )}

            <ul className={`mt-3 ${styles.rows}`}>
              {inOrder(menu.dishes).map((dish) => (
                <li key={dish.id}>
                  <div className={styles.dish}>
                    <DishPhoto name={dish.name} imageUrl={dish.imageUrl} sizes="64px" />
                    <div>
                      <b className="text-lg">{dish.name}</b>
                      {dish.isSoldOut && <span className="tag bad ml-2">Sold out</span>}
                      <p>
                        {money(dish.price)}, {plural(dish.preparedQuantity, "portion")} made
                      </p>
                      {dish.description && <p className="hint">{dish.description}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="go alt small"
                      aria-label={`Edit ${dish.name}`}
                      onClick={() => setEditing({ menuId: menu.id, dish })}
                    >
                      Edit
                    </button>
                    {menu.isActive && !dish.isSoldOut && (
                      <button
                        type="button"
                        className="go alt small"
                        aria-label={`Mark ${dish.name} as sold out`}
                        disabled={busy}
                        onClick={() =>
                          void act(
                            `${dish.name} is marked as sold out.`,
                            `/menus/dishes/${dish.id}/sold-out`,
                            "PATCH",
                          )
                        }
                      >
                        Sold out
                      </button>
                    )}
                    <ConfirmButton
                      question="Yes, remove"
                      label={dish.name}
                      disabled={busy}
                      onConfirm={() =>
                        void act(`${dish.name} is removed.`, `/menus/dishes/${dish.id}`, "DELETE")
                      }
                    >
                      Remove
                    </ConfirmButton>
                  </div>
                </li>
              ))}
            </ul>
            {menu.dishes.length === 0 && <p>This menu has no dishes yet.</p>}
            <button
              type="button"
              className="go alt small mt-3"
              onClick={() => setEditing({ menuId: menu.id })}
            >
              Add a dish
            </button>
          </section>
        );
      })}

      {editing && (
        <DishForm
          {...editing}
          onClose={() => setEditing(null)}
          onSaved={(name) => {
            setEditing(null);
            setDone(`${name} is saved.`);
            void reload();
          }}
        />
      )}
    </>
  );
}
