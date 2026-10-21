import type { ReactNode, SVGProps } from 'react';

/** Shared inline-SVG icon props. `size` sets both dimensions unless overridden. */
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
}

interface IconBaseProps extends IconProps {
  children: ReactNode;
}

/**
 * Dependency-free inline icons from plan §3.7: 16–20px, 1.5px currentColor
 * strokes, decorative by default.
 */
function IconBase({ size = 18, children, ...props }: IconBaseProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SelectIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 3.5 15 11l-5 1.2L7.6 17 4 3.5Z" />
    </IconBase>
  );
}

export function AddPinIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="13" r="3.25" />
      <path d="M10 3v5M7.5 5.5h5" />
    </IconBase>
  );
}

export function PanIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 3v14M3 10h14" />
      <path d="m10 3-2 2M10 3l2 2M17 10l-2-2M17 10l-2 2" />
      <path d="m10 17-2-2M10 17l2-2M3 10l2-2M3 10l2 2" />
    </IconBase>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8 5 4 9l4 4" />
      <path d="M4 9h8a4 4 0 0 1 0 8h-2" />
    </IconBase>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m12 5 4 4-4 4" />
      <path d="M16 9H8a4 4 0 0 0 0 8h2" />
    </IconBase>
  );
}

export function ResetIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 10a5.5 5.5 0 1 0 1.9-4.2" />
      <path d="M4 4v3.5h3.5" />
    </IconBase>
  );
}

export function MeshIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 16 10 4l6 12H4Z" />
      <path d="M7 10h6M10 10l3 6" />
    </IconBase>
  );
}

export function FitIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4" />
    </IconBase>
  );
}

export function Zoom100Icon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="8.5" cy="8.5" r="4.5" />
      <path d="m12 12 4 4" />
      <path d="M7 7.5h1.5v3" />
    </IconBase>
  );
}

export function HelpIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7" />
      <path d="M8.2 7.2a1.9 1.9 0 1 1 2.7 1.8c-.7.4-1.1.9-1.1 1.7" />
      <path d="M10 14.2h.01" />
    </IconBase>
  );
}

export function DetailsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 9v4.5M10 6.5h.01" />
    </IconBase>
  );
}

export function SaveCaretIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6 8 4 4 4-4" />
    </IconBase>
  );
}

export function InspectorIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3" y="3" width="14" height="14" rx="2" />
      <path d="M12 3v14" />
    </IconBase>
  );
}

export function CollapseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 4h12M4 16h12M7 7l3 3-3 3M14 10h3" />
    </IconBase>
  );
}

export function WarningIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 3 17 16H3L10 3Z" />
      <path d="M10 8v3.5M10 14h.01" />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m5 5 10 10M15 5 5 15" />
    </IconBase>
  );
}

/** Contract-name aliases (the `…Icon` names above remain the canonical exports). */
export {
  AddPinIcon as AddPin,
  CloseIcon as Close,
  DetailsIcon as Details,
  FitIcon as Fit,
  HelpIcon as Help,
  MeshIcon as Mesh,
  PanIcon as Pan,
  RedoIcon as Redo,
  ResetIcon as Reset,
  SaveCaretIcon as SaveCaret,
  SelectIcon as Select,
  UndoIcon as Undo,
  WarningIcon as Warning,
  Zoom100Icon as Zoom100,
};
