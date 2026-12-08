import { Icon } from "./icon";

// A popup's small × in its top-right corner (no title band: the question is the heading).
export function PopupClose({ popover }: { popover: string }) {
  return (
    <button
      className="btn quiet icon pop-x"
      type="button"
      popoverTarget={popover}
      popoverTargetAction="hide"
      aria-label="Close"
      title="Close"
    >
      <Icon name="x" />
    </button>
  );
}
