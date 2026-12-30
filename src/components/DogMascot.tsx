interface DogMascotProps {
  mood?: "happy" | "sniffing" | "sleepy";
  size?: number;
  className?: string;
}

/**
 * Custom DogSearch mascot SVG: warm shiba/corgi pup with forest-green collar.
 * Crisp vector graphics with zero emoji fallback, works cleanly on both light & dark themes.
 */
export function DogMascot({ mood = "happy", size = 36, className = "" }: DogMascotProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {/* Soft circular badge background */}
      <circle cx="32" cy="32" r="30" fill="#ECF7EE" stroke="#166534" strokeWidth="2" />

      {/* Left & Right pointy pup ears */}
      <path
        d="M15 26L13 11.5C12.8 9.8 14.7 8.8 16.1 9.8L26.5 17.5"
        fill="#D9822B"
        stroke="#292524"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M16.5 22.5L15.6 13.8L22.6 18.8" fill="#FDE6C4" />

      <path
        d="M49 26L51 11.5C51.2 9.8 49.3 8.8 47.9 9.8L37.5 17.5"
        fill="#D9822B"
        stroke="#292524"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M47.5 22.5L48.4 13.8L41.4 18.8" fill="#FDE6C4" />

      {/* Main head */}
      <ellipse
        cx="32"
        cy="34.5"
        rx="19"
        ry="16.5"
        fill="#E59842"
        stroke="#292524"
        strokeWidth="2.2"
      />

      {/* Cream lower cheeks & muzzle patch */}
      <path
        d="M15.5 36.5C16.5 45.5 23.2 50 32 50C40.8 50 47.5 45.5 48.5 36.5C44.5 34.5 40.5 34.2 37.5 35.8C35.8 36.7 34 34 32 34C30 34 28.2 36.7 26.5 35.8C23.5 34.2 19.5 34.5 15.5 36.5Z"
        fill="#FFF7E6"
      />

      {/* Cute eyebrow dots */}
      <circle cx="24" cy="26.5" r="2" fill="#FFF7E6" />
      <circle cx="40" cy="26.5" r="2" fill="#FFF7E6" />

      {/* Eyes by mood */}
      {mood === "sleepy" ? (
        <>
          <path d="M21 32.5C22.5 34.2 25.5 34.2 27 32.5" stroke="#292524" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M37 32.5C38.5 34.2 41.5 34.2 43 32.5" stroke="#292524" strokeWidth="2.2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="24" cy="32" r="2.7" fill="#292524" />
          <circle cx="25" cy="31" r="0.9" fill="#FFFFFF" />
          <circle cx="40" cy="32" r="2.7" fill="#292524" />
          <circle cx="41" cy="31" r="0.9" fill="#FFFFFF" />
        </>
      )}

      {/* Rosy cheek blushes */}
      <ellipse cx="18.5" cy="37" rx="2.7" ry="1.6" fill="#F4A3A3" opacity="0.7" />
      <ellipse cx="45.5" cy="37" rx="2.7" ry="1.6" fill="#F4A3A3" opacity="0.7" />

      {/* Nose & happy smile */}
      <ellipse cx="32" cy="37.2" rx="3.2" ry="2.2" fill="#292524" />
      <path
        d="M28.2 41.2C29.4 42.8 31 42.6 32 41.2C33 42.6 34.6 42.8 35.8 41.2"
        stroke="#292524"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Forest green collar & gold coin tag */}
      <path d="M21 49.5C25.5 52 38.5 52 43 49.5" stroke="#166534" strokeWidth="4.2" strokeLinecap="round" />
      <circle cx="32" cy="53.5" r="3" fill="#F59E0B" stroke="#292524" strokeWidth="1.4" />

      {/* Magnifying glass overlay when sniffing/searching */}
      {mood === "sniffing" && (
        <g>
          <circle cx="47.5" cy="46.5" r="6.5" fill="#FFFFFF" fillOpacity="0.9" stroke="#166534" strokeWidth="2.4" />
          <path d="M52.3 51.3L57 56" stroke="#166534" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
