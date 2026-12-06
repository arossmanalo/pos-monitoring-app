import type { ReactNode } from 'react';
import { Text as NativeText, type StyleProp, type TextStyle } from 'react-native';

import { colors, type } from './theme';

type Variant = keyof typeof type;
type Tone = 'default' | 'muted' | 'accent' | 'success' | 'warning' | 'danger' | 'onAccent' | 'onAccentMuted';

const toneColors: Record<Tone, string> = {
  default: colors.text,
  muted: colors.textMuted,
  accent: colors.accent,
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
  onAccent: colors.textOnAccent,
  onAccentMuted: colors.onAccentMuted,
};

interface Props {
  children: ReactNode;
  variant?: Variant;
  tone?: Tone;
  /** Tabular digits so columns of money line up. */
  numeric?: boolean;
  numberOfLines?: number;
  /** Shrink the text to fit one line rather than cut it off (big figures in narrow tiles). */
  fit?: boolean;
  style?: StyleProp<TextStyle>;
  accessibilityRole?: 'header' | 'text';
}

export function Text({
  children,
  variant = 'body',
  tone = 'default',
  numeric = false,
  numberOfLines,
  fit = false,
  style,
  accessibilityRole,
}: Props) {
  return (
    <NativeText
      accessibilityRole={accessibilityRole ?? (variant === 'title' || variant === 'heading' ? 'header' : 'text')}
      numberOfLines={fit ? 1 : numberOfLines}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.6 : undefined}
      style={[
        type[variant],
        { color: toneColors[tone] },
        numeric && { fontVariant: ['tabular-nums'] },
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}
