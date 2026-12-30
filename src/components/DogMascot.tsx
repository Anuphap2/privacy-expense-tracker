interface DogMascotProps {
  mood?: "happy" | "sniffing" | "sleepy" | "proud" | "worried";
  size?: number;
  className?: string;
  /** Draws only the dog, with paws resting on whatever edge sits below it. */
  peeking?: boolean;
}

/** The DogSearch Shiba. Its mood follows what the app is doing. */
export function DogMascot({ mood = "happy", size = 44, className = "", peeking = false }: DogMascotProps) {
  return (
    <svg
      width={size}
      height={peeking ? size * 0.78 : size}
      viewBox={peeking ? "8 9 64 50" : "0 0 80 80"}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {!peeking && <circle cx="40" cy="40" r="38" fill="#FFF0DC" />}

      {/* Left Ear */}
      <path
        d="M20 33L16.5 14.5C16.1 12.2 18.6 10.6 20.6 12L33.5 21.5"
        fill="#E08B35"
        stroke="#362A22"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M21.8 29L19.8 17.8L29.2 24.4" fill="#FFE6C2" />

      {/* Right Ear */}
      <path
        d="M60 33L63.5 14.5C63.9 12.2 61.4 10.6 59.4 12L46.5 21.5"
        fill="#E08B35"
        stroke="#362A22"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M58.2 29L60.2 17.8L50.8 24.4" fill="#FFE6C2" />

      {/* Fluffy Shiba Head */}
      <path
        d="M15 44C15 28.5 26 21 40 21C54 21 65 28.5 65 44C65 55.5 55 63.5 40 63.5C25 63.5 15 55.5 15 44Z"
        fill="#EDA14A"
        stroke="#362A22"
        strokeWidth="2.6"
      />

      {/* Fluffy Cream Cheeks & Muzzle */}
      <path
        d="M17.5 46C18.8 56.5 27.8 62.2 40 62.2C52.2 62.2 61.2 56.5 62.5 46C57.5 43.2 52 42.5 48 44.5C45.5 45.8 43 42.2 40 42.2C37 42.2 34.5 45.8 32 44.5C28 42.5 22.5 43.2 17.5 46Z"
        fill="#FFF9EE"
      />

      {/* Classic Shiba cream eyebrow beans */}
      <ellipse cx="30" cy="33.5" rx="3" ry="2.2" transform="rotate(-12 30 33.5)" fill="#FFF9EE" />
      <ellipse cx="50" cy="33.5" rx="3" ry="2.2" transform="rotate(12 50 33.5)" fill="#FFF9EE" />

      {/* Expressive Eyes */}
      {mood === "sleepy" ? (
        <>
          <path d="M25.5 41.5C27.5 43.8 31.5 43.8 33.5 41.5" stroke="#362A22" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M46.5 41.5C48.5 43.8 52.5 43.8 54.5 41.5" stroke="#362A22" strokeWidth="2.6" strokeLinecap="round" />
        </>
      ) : mood === "proud" ? (
        <>
          <path d="M25.5 42C27.5 39 31.5 39 33.5 42" stroke="#362A22" strokeWidth="2.7" strokeLinecap="round" />
          <path d="M46.5 42C48.5 39 52.5 39 54.5 42" stroke="#362A22" strokeWidth="2.7" strokeLinecap="round" />
        </>
      ) : mood === "worried" ? (
        <>
          <circle cx="29.5" cy="41" r="3.4" fill="#362A22" />
          <circle cx="30.8" cy="39.7" r="1.2" fill="#FFFFFF" />
          <circle cx="50.5" cy="41" r="3.4" fill="#362A22" />
          <circle cx="51.8" cy="39.7" r="1.2" fill="#FFFFFF" />
          <path d="M25.5 36.6L33 34" stroke="#362A22" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M54.5 36.6L47 34" stroke="#362A22" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="29.5" cy="40.5" r="3.4" fill="#362A22" />
          <circle cx="30.8" cy="39.2" r="1.2" fill="#FFFFFF" />
          <circle cx="50.5" cy="40.5" r="3.4" fill="#362A22" />
          <circle cx="51.8" cy="39.2" r="1.2" fill="#FFFFFF" />
        </>
      )}

      {/* Rosy Cheek Blushes */}
      <ellipse cx="22.8" cy="47.2" rx="4" ry="2.4" fill="#F8A3A3" opacity="0.72" />
      <ellipse cx="57.2" cy="47.2" rx="4" ry="2.4" fill="#F8A3A3" opacity="0.72" />

      {/* Cute Button Nose */}
      <ellipse cx="40" cy="46.5" rx="4" ry="2.8" fill="#362A22" />
      <ellipse cx="38.8" cy="45.6" rx="1.2" ry="0.7" fill="#FFFFFF" opacity="0.55" />

      {/* Happy Mouth + tiny pink tongue when proud/happy */}
      {mood === "happy" || mood === "proud" ? (
        <>
          <path
            d="M35.5 51.2C37 53.2 38.8 53 40 51.2C41.2 53 43 53.2 44.5 51.2"
            stroke="#362A22"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M38.2 52.8C38.2 55.2 41.8 55.2 41.8 52.8"
            fill="#F48B94"
            stroke="#362A22"
            strokeWidth="1.6"
          />
        </>
      ) : (
        <path
          d="M36 51.5C37.4 53 39 52.8 40 51.4C41 52.8 42.6 53 44 51.5"
          stroke="#362A22"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {peeking ? (
        <>
          <rect x="17" y="53" width="13" height="12" rx="6" fill="#FFF9EE" stroke="#362A22" strokeWidth="2.4" />
          <rect x="50" y="53" width="13" height="12" rx="6" fill="#FFF9EE" stroke="#362A22" strokeWidth="2.4" />
        </>
      ) : (
        <>
          <path
            d="M25.5 61.2C31.5 64.5 48.5 64.5 54.5 61.2"
            stroke="#17694A"
            strokeWidth="5.2"
            strokeLinecap="round"
          />
          <circle cx="40" cy="66.2" r="4" fill="#F5B335" stroke="#362A22" strokeWidth="1.8" />
          <circle cx="40" cy="66.2" r="1.4" fill="#FFF3C4" />
        </>
      )}

      {/* Magnifying Glass when sniffing slips */}
      {mood === "sniffing" && !peeking && (
        <g>
          <circle
            cx="59"
            cy="57"
            r="8.5"
            fill="#FFFFFF"
            fillOpacity="0.92"
            stroke="#17694A"
            strokeWidth="3"
          />
          <path d="M65.2 63.2L71.5 69.5" stroke="#17694A" strokeWidth="3.8" strokeLinecap="round" />
          <path d="M55.5 53.8C56.8 52.4 59 52.1 60.8 53" stroke="#86D4A6" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
