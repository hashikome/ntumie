import { Icon } from "./icon";

/** A menu's head when it opens as a sheet on a phone: its name and × (prototype sheetShell). Wider
 * screens open the menu beside its button and hide this head. */
export function SheetHead({ title, popover }: { title: string; popover: string }) {
  return (
    <div className="sheet-head">
      <b>{title}</b>
      <button
        className="btn quiet icon"
        type="button"
        popoverTarget={popover}
        popoverTargetAction="hide"
        aria-label="Close"
        title="Close"
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
