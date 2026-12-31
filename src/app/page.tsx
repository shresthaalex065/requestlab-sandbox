import { RequestLab } from "@/components/labs/RequestLab";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
      <header className="mb-8 max-w-2xl">
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#38bdf8]">
          Network Sandbox
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
          RequestLab
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#a5b0c7]">
          A focused browser HTTP client with a built-in same-origin echo target
          at <code>/api/lab/echo</code>.
        </p>
      </header>
      <RequestLab />
    </main>
  );
}
