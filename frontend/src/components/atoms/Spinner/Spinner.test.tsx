import { render, screen } from '@testing-library/react';
import { Spinner } from './Spinner';

describe('Spinner', () => {
  test('is an accessible status with visually hidden loading text', () => {
    render(<Spinner />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading…');
    expect(screen.getByText('Loading…')).toHaveClass('sr-only');
  });

  test('accepts a custom label and className', () => {
    render(<Spinner label="Loading courses" className="p-4" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading courses');
    expect(screen.getByRole('status')).toHaveClass('p-4');
  });

  test('uses the brand colour by default and white when inverse', () => {
    const { container, rerender } = render(<Spinner />);
    const ring = () => container.querySelector('[aria-hidden="true"]');
    expect(ring()).toHaveClass('h-6', 'border-t-primary-600');
    rerender(<Spinner size="sm" inverse />);
    expect(ring()).toHaveClass('h-4', 'border-t-white');
  });
});
