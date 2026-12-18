import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormField } from './FormField';

describe('FormField', () => {
  test('links the label to the input with a generated id', () => {
    render(<FormField label="Email" type="email" />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('id');
    expect(input).toHaveAttribute('type', 'email');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  test('uses a given id', () => {
    render(<FormField label="Email" id="login-email" />);
    expect(screen.getByLabelText('Email')).toHaveAttribute('id', 'login-email');
  });

  test('marks the input invalid and describes it with the error', () => {
    render(<FormField label="Email" id="email" error="Email is required" />);
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Email is required');
    expect(input).toHaveClass('border-red-500');
  });

  test('passes required to the label and the input', () => {
    render(<FormField label="Full name" required className="mb-4" />);
    expect(screen.getByRole('textbox', { name: 'Full name' })).toBeRequired();
    expect(screen.getByText('*')).toBeInTheDocument();
  });

  test('forwards value changes', async () => {
    const onChange = jest.fn();
    render(<FormField label="Name" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Al');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  test('renders a trailing control inside the field and pads the input for it', () => {
    render(<FormField label="Code" trailing={<button type="button">Copy</button>} />);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toHaveClass('pr-10');
  });
});
