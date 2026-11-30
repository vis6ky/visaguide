import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

interface PortalDropdownProps {
  id: string;
  isOpen: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  ariaLabel?: string;
  ariaMultiselectable?: boolean;
  children: ReactNode;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function PortalDropdown({
  id,
  isOpen,
  anchorRef,
  onClose,
  ariaLabel,
  ariaMultiselectable,
  children,
}: PortalDropdownProps) {
  const menuRef = useRef<HTMLUListElement>(null);
  const [coords, setCoords] = useState<DropdownCoords>({
    top: 0,
    left: 0,
    width: 312,
    maxHeight: 224,
  });

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportHeight = window.innerHeight || 768;
    const viewportWidth = window.innerWidth || 1024;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const preferredMax = 224;
    const width = rect.width > 0 ? rect.width : 312;
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));

    if (spaceBelow < 180 && spaceAbove > spaceBelow) {
      setCoords({
        bottom: viewportHeight - rect.top + 4,
        left,
        width,
        maxHeight: Math.min(preferredMax, Math.max(120, spaceAbove)),
      });
    } else {
      setCoords({
        top: rect.bottom + 4,
        left,
        width,
        maxHeight: Math.min(preferredMax, Math.max(140, spaceBelow)),
      });
    }
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const handleReposition = () => updatePosition();
    const handleOutsideMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        anchorRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, { capture: true, passive: true });
    document.addEventListener('mousedown', handleOutsideMouseDown);

    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, { capture: true });
      document.removeEventListener('mousedown', handleOutsideMouseDown);
    };
  }, [isOpen, anchorRef, onClose, updatePosition]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <ul
      ref={menuRef}
      id={id}
      role="listbox"
      aria-label={ariaLabel}
      aria-multiselectable={ariaMultiselectable}
      style={{
        position: 'fixed',
        top: coords.top,
        bottom: coords.bottom,
        left: coords.left,
        width: coords.width,
        maxHeight: coords.maxHeight,
      }}
      className="z-[70] overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
    >
      {children}
    </ul>,
    document.body
  );
}
