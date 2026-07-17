import { useEffect, useState } from "react";
import reactLogo from "./assets/react.svg";
import { invoke } from "@tauri-apps/api/core";
import { getDb } from "./db/client";
import "./App.css";

type DbStatus = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

function DbStatusBanner({ status }: { status: DbStatus }) {
  if (status.kind === "loading") {
    return <p role="status">Initializing local database…</p>;
  }
  if (status.kind === "error") {
    return (
      <p role="alert" style={{ color: "crimson" }}>
        Failed to initialize the local database: {status.message}
      </p>
    );
  }
  return <p role="status">Local database ready.</p>;
}

function App() {
  const [greetMsg, setGreetMsg] = useState("");
  const [name, setName] = useState("");
  const [dbStatus, setDbStatus] = useState<DbStatus>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    getDb()
      .then(() => {
        if (!cancelled) setDbStatus({ kind: "ready" });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : "Unknown error";
          setDbStatus({ kind: "error", message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function greet() {
    // Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
    setGreetMsg(await invoke("greet", { name }));
  }

  return (
    <main className="container">
      <h1>Welcome to NexaNote</h1>
      <DbStatusBanner status={dbStatus} />

      <div className="row">
        <a href="https://vite.dev" target="_blank">
          <img src="/vite.svg" className="logo vite" alt="Vite logo" />
        </a>
        <a href="https://tauri.app" target="_blank">
          <img src="/tauri.svg" className="logo tauri" alt="Tauri logo" />
        </a>
        <a href="https://react.dev" target="_blank">
          <img src={reactLogo} className="logo react" alt="React logo" />
        </a>
      </div>
      <p>Click on the Tauri, Vite, and React logos to learn more.</p>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          greet();
        }}
      >
        <input
          id="greet-input"
          onChange={(e) => setName(e.currentTarget.value)}
          placeholder="Enter a name..."
        />
        <button type="submit">Greet</button>
      </form>
      <p>{greetMsg}</p>
    </main>
  );
}

export default App;
