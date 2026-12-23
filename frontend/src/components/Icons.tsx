const icon = (path: string) =>
  function Icon() {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d={path} />
      </svg>
    );
  };

export const Plus = icon("M12 5v14M5 12h14");
export const Minus = icon("M5 12h14");
