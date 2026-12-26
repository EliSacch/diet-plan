import { isAxiosError } from "axios";

/** Resolves to null when the server answers 404, and keeps every other failure. */
export async function nullIfNotFound<T>(request: Promise<T>) {
  try {
    return await request;
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}
