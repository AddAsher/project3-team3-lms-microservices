import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from './useForm';

type Values = { email: string; name: string };
const validate = (values: Values) => ({
  ...(values.email ? {} : { email: 'Email is required' }),
  ...(values.name ? {} : { name: 'Name is required' }),
});

function Harness({ onValid }: { onValid: (values: Values) => Promise<void> | void }) {
  const form = useForm<Values>({ email: '', name: '' }, validate);
  const email = form.field('email');
  const name = form.field('name');
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate>
      <label>
        Email
        <input {...email} />
      </label>
      {email.error && <p>email error: {email.error}</p>}
      <label>
        Name
        <input {...name} />
      </label>
      {name.error && <p>name error: {name.error}</p>}
      <p>{form.submitting ? 'submitting' : 'idle'}</p>
      <button type="submit">Save</button>
      <button type="button" onClick={() => form.setServerErrors({ email: 'Taken' })}>
        server error
      </button>
      <button type="button" onClick={() => form.reset()}>
        reset
      </button>
      <button type="button" onClick={() => form.reset({ email: 'x@y.z', name: 'X' })}>
        reset to
      </button>
    </form>
  );
}

describe('useForm', () => {
  test('shows no errors until a field is blurred', async () => {
    render(<Harness onValid={jest.fn()} />);
    expect(screen.queryByText(/error:/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Email'));
    await userEvent.tab();
    expect(screen.getByText('email error: Email is required')).toBeInTheDocument();
    expect(screen.queryByText(/name error/)).not.toBeInTheDocument();
  });

  test('shows every error on submit and does not call onValid', async () => {
    const onValid = jest.fn();
    render(<Harness onValid={onValid} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('email error: Email is required')).toBeInTheDocument();
    expect(screen.getByText('name error: Name is required')).toBeInTheDocument();
    expect(onValid).not.toHaveBeenCalled();
  });

  test('calls onValid with the values and reports submitting meanwhile', async () => {
    let finish!: () => void;
    const onValid = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<Harness onValid={onValid} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.c');
    await userEvent.type(screen.getByLabelText('Name'), 'Al');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onValid).toHaveBeenCalledWith({ email: 'a@b.c', name: 'Al' });
    expect(screen.getByText('submitting')).toBeInTheDocument();
    finish();
    expect(await screen.findByText('idle')).toBeInTheDocument();
  });

  test('server errors show immediately and clear when the field changes', async () => {
    render(<Harness onValid={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'server error' }));
    expect(screen.getByText('email error: Taken')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'a');
    expect(screen.queryByText('email error: Taken')).not.toBeInTheDocument();
  });

  test('reset clears values and errors, optionally to new values', async () => {
    render(<Harness onValid={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'reset to' }));
    expect(screen.getByLabelText('Email')).toHaveValue('x@y.z');
    await userEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(screen.queryByText(/error:/)).not.toBeInTheDocument();
  });
});
