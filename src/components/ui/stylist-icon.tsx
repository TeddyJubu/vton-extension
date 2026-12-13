/** Palette and brush: the Stylist's mark. Takes the colour of the text around it. */
export function StylistIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="currentColor"
      aria-hidden="true"
    >
      {/* Palette; evenodd cuts the three paint wells out. */}
      <path
        fillRule="evenodd"
        d="M345 98C310 68 265 50 217 50C108 50 20 137 20 246C20 322 62 387 125 420C162 438 204 412 204 373C202 318 228 284 275 281C288 252 303 225 319 200C322 195 326 191 331 188L348 153C342 136 341 117 345 98ZM148 146a32 32 0 1 0 0 64a32 32 0 1 0 0-64ZM261 128a32 32 0 1 0 0 64a32 32 0 1 0 0-64ZM130 256a32 32 0 1 0 0 64a32 32 0 1 0 0-64Z"
      />
      {/* Bristles */}
      <path d="M456 28C460 21 469 21 475 27C499 52 496 112 481 147C471 170 449 184 424 184C390 184 362 156 362 122C362 93 382 70 409 63C432 58 443 49 456 28Z" />
      {/* Handle */}
      <path d="M360 173C376 193 401 205 428 204L414 237C417 240 418 244 416 249C396 322 362 392 318 447C298 472 277 489 262 489C252 489 248 474 249 452C254 372 288 281 335 211C337 207 341 205 345 206Z" />
    </svg>
  );
}
