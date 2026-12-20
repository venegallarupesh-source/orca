import { Unplug } from 'lucide-react';

interface ConnectionNoticeProps {
  title: string;
  description: string;
}

export function ConnectionNotice({ title, description }: ConnectionNoticeProps) {
  return (
    <div
      role="status"
      className="flex items-start gap-3.5 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-4 text-[#5C3A0E] dark:text-[#F6D59D]"
    >
      <Unplug
        className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
        strokeWidth={2}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="text-sm font-bold leading-snug">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-[#6F4816] dark:text-[#E5C185]">
          {description}
        </p>
      </div>
    </div>
  );
}
