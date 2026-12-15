import { vi } from "vitest";
import { WebSocket, type ClientOptions } from "ws";

// Aides réservées aux tests (le dossier testing/ est exclu du build de production).

export type ServerMessage = { type: string } & Record<string, unknown>;

// Client WebSocket de test : garde tous les messages reçus, et permet d'attendre
// un message précis ou la fermeture de la connexion.
export async function connect(url: string, options?: ClientOptions) {
  const socket = new WebSocket(url, options);
  const received: ServerMessage[] = [];
  socket.on("message", (data) => received.push(JSON.parse(data.toString()) as ServerMessage));
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
  });
  socket.on("error", () => {}); // La fermeture suffit aux tests.
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });

  const client = {
    socket,
    received,
    closed,
    send(message: unknown) {
      socket.send(typeof message === "string" ? message : JSON.stringify(message));
    },
    // Attend un message reçu qui ressemble à `expected` (mêmes valeurs pour les champs donnés).
    async waitFor(expected: Record<string, unknown>) {
      return vi.waitFor(
        () => {
          const message = received.find((m) => Object.entries(expected).every(([key, value]) => m[key] === value));
          if (!message) throw new Error(`no message ${JSON.stringify(expected)} in ${JSON.stringify(received)}`);
          return message;
        },
        { timeout: 2000, interval: 5 },
      );
    },
    async authenticate(token: string) {
      client.send({ type: "auth", token });
      return client.waitFor({ type: "ready" });
    },
    async subscribe(channelId: string) {
      client.send({ type: "subscribe", channelId });
      return client.waitFor({ type: "subscribed", channelId });
    },
    close() {
      socket.close();
      return closed;
    },
  };
  return client;
}

export type TestClient = Awaited<ReturnType<typeof connect>>;
