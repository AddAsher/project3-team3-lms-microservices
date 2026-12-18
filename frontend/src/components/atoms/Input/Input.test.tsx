import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Input } from './Input';

describe('Input', () => {
  test('forwards native props and accepts typing', async () => {
    const onChange = jest.fn();
    render(<Input aria-label="Email" type="email" placeholder="you@x.com" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('placeholder', 'you@x.com');
    await userEvent.type(input, 'a');
    expect(onChange).toHaveBeenCalled();
  });

  test('has a neutral border and a primary focus ring by default', () => {
    render(<Input aria-label="Name" />);
    expect(screen.getByRole('textbox')).toHaveClass('border-gray-300', 'focus:ring-primary-400');
  });

  test('shows a red border when hasError is set', () => {
    render(<Input aria-label="Name" hasError className="mt-1" />);
    const input = screen.getByRole('textbox');
    expect(input).toHaveClass('border-red-500', 'mt-1');
    expect(input).not.toHaveAttribute('hasError');
  });

  test('passes a ref to the input element', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input aria-label="Name" ref={ref} />);
    expect(ref.current).toBe(screen.getByRole('textbox'));
  });
});
