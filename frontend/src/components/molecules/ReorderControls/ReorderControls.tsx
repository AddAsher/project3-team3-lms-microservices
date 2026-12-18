import { Button } from '../../atoms/Button/Button';

type ReorderControlsProps = {
  itemName: string; // used so screen readers say "Move Loops up"
  onMoveUp: () => void;
  onMoveDown: () => void;
  isFirst?: boolean;
  isLast?: boolean;
};

// The ▲▼ buttons next to a lesson or module. They only shout "move me"; the parent does the moving.
export const ReorderControls = ({
  itemName,
  onMoveUp,
  onMoveDown,
  isFirst = false,
  isLast = false,
}: ReorderControlsProps) => (
  <span className="inline-flex gap-1">
    <Button
      variant="secondary"
      size="sm"
      aria-label={`Move ${itemName} up`}
      onClick={onMoveUp}
      disabled={isFirst}
    >
      ▲
    </Button>
    <Button
      variant="secondary"
      size="sm"
      aria-label={`Move ${itemName} down`}
      onClick={onMoveDown}
      disabled={isLast}
    >
      ▼
    </Button>
  </span>
);
