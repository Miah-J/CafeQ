import Image from "next/image";
import styles from "./DishPhoto.module.css";

/** Cut-out stock photos, used only for a dish of exactly this name. */
const STOCK_PHOTOS: Record<string, string> = {
  "harvest bowl": "harvest",
  "tomato spaghetti": "spaghetti",
  "beetroot salad": "salad",
  "sesame chicken rice": "chicken",
  "blueberry bowl": "smoothie",
};

const SMALL_WORDS = new Set(["with", "and", "in", "on", "of", "the", "a"]);

function initials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const main = words.filter((word) => !SMALL_WORDS.has(word.toLowerCase()));
  return (main.length ? main : words)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

const stockPhoto = (name: string) => STOCK_PHOTOS[name.trim().toLowerCase()];

export const hasPhoto = (dish: { name: string; imageUrl?: string | null }) =>
  Boolean(dish.imageUrl || stockPhoto(dish.name));

export interface DishPhotoProps {
  name: string;
  imageUrl?: string | null;
  /** The width it is shown at, for the image optimiser. */
  sizes: string;
  eager?: boolean;
  /** Leaves an empty plate without initials, for when the edge cuts it off. */
  cropped?: boolean;
  className?: string;
}

/**
 * A dish seen from above. The photo is decoration: the name is always written
 * beside it. A dish without a photo gets an empty plate with its initials.
 */
export default function DishPhoto({ name, imageUrl, sizes, eager, cropped, className }: DishPhotoProps) {
  const stock = stockPhoto(name);
  const frame = `${styles.frame} ${className ?? ""}`;

  if (imageUrl) {
    return (
      <span className={`${frame} ${styles.plate}`}>
        {/* Uploads come from the API, which the image optimiser may not reach. */}
        <Image src={imageUrl} alt="" width={600} height={600} unoptimized loading={eager ? "eager" : "lazy"} />
      </span>
    );
  }
  if (stock) {
    return (
      <span className={frame}>
        <Image
          src={`/photos/${stock}.webp`}
          alt=""
          width={1100}
          height={1100}
          sizes={sizes}
          loading={eager ? "eager" : "lazy"}
        />
      </span>
    );
  }
  return (
    <span className={`${frame} ${styles.plate}`} aria-hidden="true">
      <span className={styles.well}>{!cropped && initials(name)}</span>
    </span>
  );
}
