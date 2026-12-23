"use client";

import { useId, useState } from "react";
import Messages from "@/components/admin/Messages";
import DishPhoto from "@/components/DishPhoto";
import Field from "@/components/Field";
import Sheet from "@/components/Sheet";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { DIETARY_TAGS, type Dish } from "@/lib/menu";

export default function DishForm({
  menuId,
  dish,
  onClose,
  onSaved,
}: {
  menuId: string;
  /** Left out when it is a new dish. */
  dish?: Dish;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const { busy, error, run } = useAction();
  const id = useId();
  const [name, setName] = useState(dish?.name ?? "");
  const [description, setDescription] = useState(dish?.description ?? "");
  const [price, setPrice] = useState(dish ? String(Number(dish.price)) : "");
  const [portions, setPortions] = useState(
    dish && !dish.isSoldOut ? String(dish.preparedQuantity) : "",
  );
  const [tags, setTags] = useState(dish?.dietaryTags ?? []);
  const [imageUrl, setImageUrl] = useState(dish?.imageUrl ?? null);

  const upload = (file?: File) => {
    if (!file) return;
    void run(async () => {
      const form = new FormData();
      form.append("image", file);
      const saved = await api<{ imageUrl: string | null }>("/menus/upload-image", "POST", form);
      setImageUrl(saved.imageUrl);
    });
  };

  const stock = () => {
    if (!dish?.isSoldOut) return { preparedQuantity: Number(portions) };
    // Without the flag, saving anything puts a sold-out dish back on sale.
    return portions ? { preparedQuantity: Number(portions), isSoldOut: false } : { isSoldOut: true };
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api(
        dish ? `/menus/dishes/${dish.id}` : `/menus/${menuId}/dishes`,
        dish ? "PATCH" : "POST",
        {
          name,
          description,
          price: Number(price),
          dietaryTags: tags,
          ...(imageUrl && { imageUrl }),
          ...stock(),
        },
      );
      onSaved(name);
    });
  };

  return (
    <Sheet title={dish ? "Edit the dish" : "Add a dish"} onClose={onClose}>
      <form className="form px-[18px]" onSubmit={save}>
        <Messages errors={[error]} />
        <Field label="Name" required value={name} onChange={setName} />
        <div className="field">
          <label htmlFor={`${id}-text`}>Description, optional</label>
          <textarea
            id={`${id}-text`}
            className="input"
            rows={3}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className="pair">
          <Field
            label="Price in KES"
            type="number"
            min={1}
            step={1}
            required
            value={price}
            onChange={setPrice}
          />
          <Field
            label="Portions made"
            type="number"
            min={0}
            step={1}
            required={!dish?.isSoldOut}
            value={portions}
            onChange={setPortions}
          />
        </div>
        {dish?.isSoldOut && (
          <p className="hint">
            This dish is sold out, with {dish.preparedQuantity} made so far. Enter a higher total to
            sell more, or leave it empty.
          </p>
        )}
        <div className="box m-0! chips" role="group" aria-label="Dietary tags">
          {DIETARY_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              className="chip"
              aria-pressed={tags.includes(tag)}
              onClick={() =>
                setTags(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag])
              }
            >
              {tag}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor={`${id}-photo`}>Photo, optional</label>
          <div className="flex items-center gap-3">
            <span className="w-20 flex-none">
              <DishPhoto name={name || "?"} imageUrl={imageUrl} sizes="80px" />
            </span>
            <input
              id={`${id}-photo`}
              className="input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => upload(event.target.files?.[0])}
            />
          </div>
        </div>
        <button type="submit" className="go wide" disabled={busy}>
          {busy ? "One moment" : "Save"}
        </button>
      </form>
    </Sheet>
  );
}
