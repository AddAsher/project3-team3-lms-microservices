import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from './Button';

describe('Button', () => {
  test('renders its label', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  test('calls onClick when clicked', async () => {
    const onClick = jest.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('defaults to type="button"', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });

  test('allows overriding type', () => {
    render(<Button type="submit">Save</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
  });

  test('defaults to the primary theme variant and md size', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button')).toHaveClass(
      'bg-primary-600',
      'hover:bg-primary-700',
      'focus-visible:ring-primary-400',
      'px-4',
      'py-2',
    );
  });

  test.each([
    ['secondary', 'bg-surface'],
    ['danger', 'bg-red-600'],
    ['ghost', 'bg-transparent'],
  ] as const)('applies the %s variant', (variant, expected) => {
    render(<Button variant={variant}>Save</Button>);
    expect(screen.getByRole('button')).toHaveClass(expected);
  });

  test.each([
    ['sm', 'px-2.5'],
    ['lg', 'px-5'],
  ] as const)('applies the %s size', (size, expected) => {
    render(<Button size={size}>Save</Button>);
    expect(screen.getByRole('button')).toHaveClass(expected);
  });

  test('keeps a custom className alongside its own classes', () => {
    render(<Button className="w-full">Save</Button>);
    expect(screen.getByRole('button')).toHaveClass('w-full', 'bg-primary-600');
  });

  test('is disabled, styled as disabled and not clickable', async () => {
    const onClick = jest.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    expect(button).toHaveClass('disabled:bg-primary-300');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  test('passes a ref to the button element', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Save</Button>);
    expect(ref.current).toBe(screen.getByRole('button'));
  });
});
