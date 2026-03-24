import { nanoid } from "nanoid";
export const newId = (prefix: string, size = 10) => `${prefix}_${nanoid(size)}`;