const paths = {
  close: "M6 6l12 12M6 18L18 6",
  copy: "M8 9a2 2 0 012-2h9a2 2 0 012 2v10a2 2 0 01-2 2h-9a2 2 0 01-2-2z M16 7V5a2 2 0 00-2-2H5a2 2 0 00-2 2v9a2 2 0 002 2h3",
  check: "M4 12l5 5L20 6",
  shield: "M12 2 3.5 5.5V11c0 5 3.5 8.6 8.5 11 5-2.4 8.5-6 8.5-11V5.5L12 2Z M8.5 11.5l2.4 2.4 4.7-5",
  next: "M4 12h16m-7-7 7 7-7 7",
  up: "M12 20V4m-7 7 7-7 7 7",
  down: "M12 4v16m7-7-7 7-7-7",
  grip: "M9 5v.1M15 5v.1M9 12v.1M15 12v.1M9 19v.1M15 19v.1",
  route: "M8 18a3 3 0 11-6 0 3 3 0 016 0Zm14-12a3 3 0 11-6 0 3 3 0 016 0ZM8 18h10a3 3 0 000-6H6a3 3 0 010-6h10",
  sliders: "M3 7h3m6 0h9M3 17h10m6 0h2M12 7a3 3 0 11-6 0 3 3 0 016 0Zm7 10a3 3 0 11-6 0 3 3 0 016 0Z",
  clock: "M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM12 7v5l3 2",
  reset: "M3 4v6h6M3 10a9 9 0 119 11 9 9 0 01-8-5",
  screen: "M4 4h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2ZM8 21h8m-4-3v3",
}

export function RouteIcon(props: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={props.name === "grip" ? 3.5 : 1.75}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={paths[props.name]} />
    </svg>
  )
}
