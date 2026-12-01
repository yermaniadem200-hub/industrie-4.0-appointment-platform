import { cn } from "@/lib/utils";

export type MascotMood = "happy" | "attentive" | "gentle";

export function MascotOwl({
  mood,
  check = false,
  className,
}: {
  mood: MascotMood;
  check?: boolean;
  className?: string;
}) {
  const happy = mood === "happy";
  const gentle = mood === "gentle";
  return (
    <span className={cn("mascot inline-flex", `mascot-${mood}`, className)} aria-hidden="true">
      <svg viewBox="0 0 64 64" className="h-full w-full overflow-visible">
        <ellipse cx="32" cy="58" rx="12" ry="2.2" fill="#000" opacity="0.12" />
        <path d="M16 28 20 8 30 24Z" fill="#E7C29A" />
        <path d="M48 28 44 8 34 24Z" fill="#E7C29A" />
        <path d="M18 26 21 14 27 23Z" fill="#C47B62" />
        <path d="M46 26 43 14 37 23Z" fill="#C47B62" />
        <ellipse cx="32" cy="36" rx="20" ry="18" fill="#F3D2AA" />
        <ellipse cx="32" cy="34" rx="14" ry="12" fill="#FBE6CF" />
        <Eye cx={24} mood={mood} />
        <Eye cx={40} mood={mood} />
        <path d="M29 38h6l-3 5Z" fill="#E08A3C" />
        {happy ? (
          <path
            d="M26 44c2.2 3 9.8 3 12 0"
            fill="none"
            stroke="#C47B62"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        ) : gentle ? (
          <path
            d="M27 45c1.8 1.6 7.2 1.6 10 0"
            fill="none"
            stroke="#C47B62"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        ) : (
          <path d="M28 44h8" fill="none" stroke="#C47B62" strokeWidth="1.5" strokeLinecap="round" />
        )}
        {check && (
          <path
            className="owl-check"
            d="M22 49 l6 6 14-15"
            fill="none"
            stroke="#3E7A56"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </span>
  );
}

function Eye({ cx, mood }: { cx: number; mood: MascotMood }) {
  if (mood === "happy") {
    return (
      <path
        d={`M${cx - 5} 32c1.6-3 8.4-3 10 0`}
        fill="none"
        stroke="#3A2A22"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    );
  }
  return (
    <g>
      <circle cx={cx} cy="31" r="5.2" fill="#fff" />
      <circle cx={cx + 0.6} cy="32" r="2.4" fill="#3A2A22" />
      <circle cx={cx + 1.4} cy="31" r="0.8" fill="#fff" />
      {mood === "gentle" && (
        <path
          d={`M${cx - 5.4} 28.5h10.8`}
          stroke="#F3D2AA"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}
