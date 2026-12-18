import { render, screen } from '@testing-library/react';
import { Avatar } from './Avatar';
import { initials } from './initials';

describe('Avatar', () => {
  test.each([
    ['Avery Collins', 'AC'],
    ['  maria   de la cruz ', 'MD'],
    ['Cher', 'C'],
    ['', ''],
  ])('initials(%j) is %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  test('renders decorative initials in a primary circle', () => {
    render(<Avatar name="Avery Collins" className="ring-2" />);
    const avatar = screen.getByText('AC');
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
    expect(avatar).toHaveClass('bg-primary-100', 'h-10', 'ring-2');
  });

  test.each([
    ['sm', 'h-8'],
    ['lg', 'h-16'],
  ] as const)('supports the %s size', (size, expected) => {
    render(<Avatar name="Avery Collins" size={size} />);
    expect(screen.getByText('AC')).toHaveClass(expected);
  });
});
