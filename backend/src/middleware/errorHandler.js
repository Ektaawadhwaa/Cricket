import { AppError } from "../errors/AppError.js";

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError || err?.isOperational) {
    const status = err.status || 500;
    if (status >= 500) {
      console.warn("[error]", { status, code: err.code, path: req?.path });
    }
    return res.status(status).json({ message: err.message });
  }

  if (err?.status && err.status < 500) {
    return res.status(err.status).json({ message: err.message });
  }

  console.error("[error]", {
    status: 500,
    path: req?.path,
    code: err?.code,
    message: err?.message
  });
  return res.status(500).json({ message: "Internal server error" });
}
