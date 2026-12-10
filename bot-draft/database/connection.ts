import mongoose from "mongoose";

const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
  throw new Error(
    "MONGO_URI is not defined. Add it to your .env file before starting the app or bot."
  );
}

/**
 * In Next.js dev mode, hot-reloading re-executes modules on every file change.
 * Without caching, that creates a new Mongoose connection every time, and you
 * hit MongoDB's connection limit within minutes. We cache the connection (and
 * the in-flight connection promise) on the Node.js global object, which is
 * NOT cleared between hot reloads, so we always reuse the same connection.
 *
 * The Discord bot process (bot/index.js) requires this same file via
 * ts-node/register or a compiled JS output, and gets the same benefit: if the
 * bot ever imports this module more than once (e.g. from multiple handlers),
 * it won't open duplicate connections either.
 */

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var _mongooseCache: MongooseCache | undefined;
}

let cached: MongooseCache = global._mongooseCache ?? { conn: null, promise: null };

if (!global._mongooseCache) {
  global._mongooseCache = cached;
}

export async function connectDB(): Promise<typeof mongoose> {
  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10000,
    };

    cached.promise = mongoose.connect(MONGO_URI as string, opts).then((m: typeof mongoose) => {
      console.log("[database] MongoDB connected");
      return m;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (err: unknown) {
    // If connection fails, clear the cached promise so the NEXT call
    // retries instead of permanently returning a rejected promise.
    cached.promise = null;
    throw err;
  }

  return cached.conn;
}

mongoose.connection.on("disconnected", () => {
  console.warn("[database] MongoDB disconnected — will reconnect on next query");
  cached.conn = null;
  cached.promise = null;
});

mongoose.connection.on("error", (err: Error) => {
  console.error("[database] MongoDB connection error:", err);
});

export default connectDB;
