import type { AuthPayload } from "./middleware/auth";

/**
 * A tiny in-process router. The API's routes used to run on a separate Express
 * server; they now run inside this Next app, called directly by `api()` in
 * lib/api.ts with no network hop. Nothing here is reachable from the internet —
 * only the route handlers under app/api are.
 */
export interface Request {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  /** Parsed JSON body; undefined when none was sent. */
  body?: Record<string, unknown>;
  /** Bearer token of the admin or Churro AI member making the call. */
  token?: string;
  user?: AuthPayload;
  memberId?: string;
}

export class Response {
  statusCode = 200;
  body: unknown = {};
  sent = false;

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): this {
    this.body = body;
    this.sent = true;
    return this;
  }
}

/** Runs in order until one sends a response. Throw an HttpError to stop with a status. */
export type Handler = (req: Request, res: Response) => unknown;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Route {
  method: Method;
  segments: string[];
  handlers: Handler[];
}

const split = (path: string) => path.split("/").filter(Boolean);

class RouterImpl {
  private routes: Route[] = [];
  private shared: Handler[] = [];

  /** Runs before every route registered after this call. */
  use(...handlers: Handler[]) {
    this.shared.push(...handlers);
  }

  private add(method: Method, path: string, handlers: Handler[]) {
    this.routes.push({ method, segments: split(path), handlers: [...this.shared, ...handlers] });
  }

  get(path: string, ...handlers: Handler[]) {
    this.add("GET", path, handlers);
  }
  post(path: string, ...handlers: Handler[]) {
    this.add("POST", path, handlers);
  }
  put(path: string, ...handlers: Handler[]) {
    this.add("PUT", path, handlers);
  }
  patch(path: string, ...handlers: Handler[]) {
    this.add("PATCH", path, handlers);
  }
  delete(path: string, ...handlers: Handler[]) {
    this.add("DELETE", path, handlers);
  }

  /** First route that fits, in registration order; `:name` matches one segment. */
  match(method: string, segments: string[]): { handlers: Handler[]; params: Record<string, string> } | null {
    for (const route of this.routes) {
      if (route.method !== method || route.segments.length !== segments.length) continue;
      const params: Record<string, string> = {};
      const fits = route.segments.every((part, i) => {
        if (!part.startsWith(":")) return part === segments[i];
        params[part.slice(1)] = decodeURIComponent(segments[i]);
        return true;
      });
      if (fits) return { handlers: route.handlers, params };
    }
    return null;
  }
}

export type Router = RouterImpl;
export const Router = () => new RouterImpl();
