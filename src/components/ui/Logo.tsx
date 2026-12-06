export type LogoSize = 'sm' | 'md' | 'lg' | 'xl';

export interface LogoProps {
  size?: LogoSize;
  className?: string;
}

export function Logo({ size = 'md', className = '' }: LogoProps) {
  return (
    <img
      src="/logo.png"
      alt="ShopVault Logo"
      className={`sv-logo sv-logo-${size} ${className}`.trim()}
    />
  );
}
