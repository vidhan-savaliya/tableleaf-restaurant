import { defineConfig } from "vite";
import sharp from "sharp";

export default defineConfig({
  plugins: [
    {
      name: "restaurant-photos",
      apply: "build",
      async buildStart() {
        await Promise.all(
          ["welcome", "dishes", "special"].map(async (name) => {
            const source = await sharp("public/" + name + ".png")
              .webp({ quality: 83 })
              .toBuffer();
            this.emitFile({ type: "asset", fileName: name + ".webp", source });
          }),
        );
      },
    },
  ],
});
