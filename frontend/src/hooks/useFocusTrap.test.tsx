import { useRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useFocusTrap } from './useFocusTrap';

function Harness({
  onEscape,
  withInitial = false,
  empty = false,
}: {
  onEscape?: () => void;
  withInitial?: boolean;
  empty?: boolean;
}) {
  const [active, setActive] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const initialRef = useRef<HTMLButtonElement>(null);
  useFocusTrap(ref, active, { onEscape, initialFocusRef: withInitial ? initialRef : undefined });
  return (
    <>
      <button onClick={() => setActive(true)}>open</button>
      <button>outside</button>
      {active && (
        <div ref={ref} tabIndex={-1} data-testid="trap">
          {!empty && (
            <>
              <button>first</button>
              <button ref={initialRef}>middle</button>
              <button onClick={() => setActive(false)}>last</button>
            </>
          )}
        </div>
      )}
    </>
  );
}

function NoOptionsHarness() {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true);
  return (
    <div ref={ref}>
      <button>only</button>
    </div>
  );
}

describe('useFocusTrap', () => {
  test('works without options', () => {
    render(<NoOptionsHarness />);
    expect(screen.getByRole('button', { name: 'only' })).toHaveFocus();
  });

  test('focuses the first element, cycles with Tab / Shift+Tab and restores focus', async () => {
    render(<Harness />);
    const open = screen.getByRole('button', { name: 'open' });
    await userEvent.click(open);
    expect(screen.getByRole('button', { name: 'first' })).toHaveFocus();

    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'last' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'first' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'middle' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'last' }));
    expect(open).toHaveFocus();
  });

  test('pulls focus back in when it escaped the container', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    screen.getByRole('button', { name: 'outside' }).focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'first' })).toHaveFocus();
    screen.getByRole('button', { name: 'outside' }).focus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'last' })).toHaveFocus();
  });

  test('calls onEscape and ignores other keys', async () => {
    const onEscape = jest.fn();
    render(<Harness onEscape={onEscape} />);
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    await userEvent.keyboard('a');
    expect(onEscape).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  test('Escape without a handler does nothing', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('trap')).toBeInTheDocument();
  });

  test('focuses initialFocusRef when given', async () => {
    render(<Harness withInitial />);
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByRole('button', { name: 'middle' })).toHaveFocus();
  });

  test('focuses the container itself and blocks Tab when it has nothing focusable', async () => {
    render(<Harness empty />);
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    const trap = screen.getByTestId('trap');
    expect(trap).toHaveFocus();
    await userEvent.tab();
    expect(trap).toHaveFocus();
  });
});
