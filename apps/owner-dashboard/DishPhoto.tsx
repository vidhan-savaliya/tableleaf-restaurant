import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Photo } from "../ui.tsx";

const presets = [
  "Butter Chicken",
  "Paneer Tikka",
  "Lamb Biryani",
  "Samosa",
  "Tandoori Chicken",
  "Dal Makhani",
  "Garlic Naan",
  "Jeera Rice",
  "Paneer Butter Masala",
  "Gulab Jamun",
  "Mango Lassi",
  "Mint Lime Soda",
];

async function prepare(file: File) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    image.close();
  }
}

export default function DishPhoto({
  initial,
  disabled,
  preparing,
  setPreparing,
}: {
  initial: string;
  disabled: boolean;
  preparing: boolean;
  setPreparing: (busy: boolean) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState(initial);
  const [upload, setUpload] = useState("");
  const [error, setError] = useState("");
  const custom = !!upload || photo.length === 36;
  function choose(value: string) {
    setPhoto(value);
    setUpload("");
    setError("");
  }
  async function pick(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return setError("Choose a JPG, PNG or WebP photo.");
    if (file.size > 10 * 1024 * 1024)
      return setError("Choose a photo up to 10 MB.");
    setPreparing(true);
    setError("");
    try {
      const preview = await prepare(file);
      setUpload(preview);
      setPhoto("");
    } catch {
      setError("Could not read the photo. Choose another image.");
    } finally {
      setPreparing(false);
    }
  }
  return (
    <div className="dishPhotoPicker">
      <div className="row">
        <strong>
          Dish photo <span>(optional)</span>
        </strong>
        {(photo || upload) && (
          <button
            type="button"
            className="clearPhoto"
            disabled={disabled || preparing}
            onClick={() => choose("")}
          >
            Remove photo
          </button>
        )}
      </div>
      <div className="flex">
        {upload ? (
          <img className="photo" src={upload} alt="Dish photo preview" />
        ) : (
          <Photo photo={photo} />
        )}
        <div>
          <input type="hidden" name="photo" value={photo} />
          {upload && <input type="hidden" name="photoUpload" value={upload} />}
          <input
            hidden
            ref={picker}
            type="file"
            aria-label="Dish photo"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
          <button
            type="button"
            disabled={disabled || preparing}
            onClick={() => picker.current?.click()}
          >
            <ImagePlus />{" "}
            {preparing
              ? "Preparing…"
              : custom
                ? "Replace photo"
                : "Upload photo"}
          </button>
          <small>JPG, PNG or WebP · Up to 10 MB</small>
        </div>
      </div>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {!custom && (
        <select
          aria-label="Menu photo"
          value={photo}
          disabled={disabled || preparing}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Use restaurant logo</option>
          <optgroup label="Preset photos">
            {presets.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </optgroup>
        </select>
      )}
    </div>
  );
}
