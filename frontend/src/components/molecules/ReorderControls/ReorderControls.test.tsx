import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReorderControls } from './ReorderControls';

describe('ReorderControls', () => {
  test('calls onMoveUp and onMoveDown when clicked', async () => {
    const onMoveUp = jest.fn();
    const onMoveDown = jest.fn();
    render(<ReorderControls itemName="Loops" onMoveUp={onMoveUp} onMoveDown={onMoveDown} />);

    await userEvent.click(screen.getByRole('button', { name: 'Move Loops up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Loops down' }));

    expect(onMoveUp).toHaveBeenCalledTimes(1);
    expect(onMoveDown).toHaveBeenCalledTimes(1);
  });

  test('greys out ▲ for the first item', () => {
    render(<ReorderControls itemName="Variables" onMoveUp={jest.fn()} onMoveDown={jest.fn()} isFirst />);
    expect(screen.getByRole('button', { name: 'Move Variables up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Variables down' })).toBeEnabled();
  });

  test('greys out ▼ for the last item', () => {
    render(<ReorderControls itemName="Extra" onMoveUp={jest.fn()} onMoveDown={jest.fn()} isLast />);
    expect(screen.getByRole('button', { name: 'Move Extra up' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move Extra down' })).toBeDisabled();
  });
});
