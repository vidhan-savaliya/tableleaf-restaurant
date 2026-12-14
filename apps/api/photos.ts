import sharp from "sharp";
import type { Query } from "../../packages/database/db.ts";
import { check, Problem } from "./service.ts";

// The picker sends a resized JPEG. Decode and re-encode on the server so
// neither arbitrary files nor camera metadata reach the public menu.
export async function encodePhoto(input: unknown) {
  const prefix = "data:image/jpeg;base64,";
  check(
    typeof input === "string" && input.startsWith(prefix),
    "Choose a valid photo.",
  );
  const bytes = Buffer.from(input.slice(prefix.length), "base64");
  check(bytes[0] === 0xff && bytes[1] === 0xd8, "Choose a valid photo.");
  const image = await sharp(bytes, {
    limitInputPixels: 1600000,
    failOn: "warning",
  })
    .rotate()
    .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()
    .catch(() => {
      throw new Problem("Could not read the photo. Choose another image.");
    });
  check(image.length <= 1048576, "Choose a smaller photo.");
  return image;
}

export async function savePhoto(
  q: Query,
  itemId: string,
  version: string,
  image?: Buffer,
) {
  if (image) {
    await q(
      `insert into dish_photos (item_id,version,image) values ($1,$2,$3)
       on conflict (item_id) do update set version=excluded.version,image=excluded.image`,
      [itemId, version, image],
    );
  } else if (version.length === 36) {
    const [existing] = await q(
      "select 1 from dish_photos where item_id=$1 and version=$2",
      [itemId, version],
    );
    check(existing, "Photo has changed. Reopen this dish and try again.", 409);
  } else {
    await q("delete from dish_photos where item_id=$1", [itemId]);
  }
}
