import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06436] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E8] disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-[#CD441A] text-[#FFFEFA] hover:bg-[#B53913]',
        ink: 'bg-[#20201D] text-[#FFFEFA] hover:bg-[#353530]',
        outline: 'border border-[#D9D0C1] bg-[#FFFEFA] text-[#20201D] hover:bg-[#F5F1E8]',
        ghost: 'text-[#20201D] hover:bg-[#D9D0C1]/40',
        danger: 'border border-red-300 bg-red-50 text-red-900 hover:bg-red-100',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-11 px-5 text-sm',
      },
    },
    defaultVariants: {
      variant: 'ink',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-tight',
  {
    variants: {
      tone: {
        neutral: 'border-[#D9D0C1] bg-[#F5F1E8] text-[#20201D]',
        signal: 'border-[#F06436]/35 bg-[#F06436]/10 text-[#b53e17]',
        sage: 'border-[#A8B5A0] bg-[#A8B5A0]/25 text-[#20201D]',
        ink: 'border-[#20201D] bg-[#20201D] text-[#FFFEFA]',
        danger: 'border-red-300 bg-red-50 text-red-800',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export function Badge({
  className,
  tone,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function Panel({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]', className)}
      {...props}
    />
  );
}

export function FieldLabel({
  className,
  htmlFor,
  children,
  required,
}: {
  className?: string;
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn('block text-xs font-semibold tracking-wide text-[#20201D] uppercase', className)}
    >
      {children}
      {required && <span className="ml-1 text-[#F06436]">*</span>}
    </label>
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'mt-1.5 block w-full rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 py-2 text-sm text-[#20201D] placeholder:text-[#20201D]/60 focus:border-[#20201D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CD441A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E8]',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'mt-1.5 block w-full rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 py-2 text-sm text-[#20201D] placeholder:text-[#20201D]/60 focus:border-[#20201D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CD441A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E8]',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'mt-1.5 block w-full rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 py-2 text-sm text-[#20201D] focus:border-[#20201D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CD441A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F5F1E8]',
      className,
    )}
    {...props}
  />
));
Select.displayName = 'Select';

export function Notice({
  tone = 'neutral',
  title,
  children,
  className,
}: {
  tone?: 'neutral' | 'signal' | 'sage' | 'danger';
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const styles = {
    neutral: 'border-[#D9D0C1] bg-[#F5F1E8] text-[#20201D]',
    signal: 'border-[#F06436]/40 bg-[#F06436]/8 text-[#20201D]',
    sage: 'border-[#A8B5A0] bg-[#A8B5A0]/20 text-[#20201D]',
    danger: 'border-red-300 bg-red-50 text-red-900',
  }[tone];

  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live={tone === 'danger' ? 'assertive' : 'polite'}
      className={cn('rounded-md border px-4 py-3 text-sm', styles, className)}
    >
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? 'mt-0.5 text-sm opacity-95' : ''}>{children}</div>
    </div>
  );
}
