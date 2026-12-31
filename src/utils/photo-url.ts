import { z } from "zod";
import { demoMode } from "../config/env";

/** A photo hosted in Cloudinary. The demo also accepts the sample pictures that ship with the site. */
export const photoUrl = (message = "Upload the photo first") =>
  z
    .string()
    .max(500)
    .refine((v) => (z.string().url().safeParse(v).success && v.startsWith("https://res.cloudinary.com/")) || (demoMode && /^\/demo\/[a-z0-9-]+\.svg$/.test(v)), message);
