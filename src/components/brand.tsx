export function Brand({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <img
        src="/favicon.svg"
        alt=""
        width={32}
        height={32}
        className="size-8 shrink-0 rounded-md"
      />
      <div className="min-w-0 leading-none">
        <div className="font-display text-xl font-semibold">JETTYFLOW</div>
        <div className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-widest opacity-70">
          Jetty Management System
        </div>
      </div>
    </div>
  );
}
