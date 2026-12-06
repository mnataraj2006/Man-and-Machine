import React from 'react';

const HIGHLIGHTS = [
  'Membership status',
  'Workout plans',
  'Attendance history',
  'Online renewals',
];

export default function MemberExperienceSection() {
  return (
    <section className="gl-section bg-[#FFFFFF]">
      <div className="gl-container grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="space-y-5 lg:col-span-5">
          <h2 className="gl-h2 text-[#17171A]">A better experience for your members.</h2>
          <p className="gl-lead text-[#62626A]">
            Memberships, workouts, attendance and renewals — accessible from their own account.
          </p>

          <ul className="grid grid-cols-2 gap-2.5 pt-1">
            {HIGHLIGHTS.map((item) => (
              <li
                key={item}
                className="rounded-[6px] border border-[#E5E5E5] bg-[#F7F7F5] px-3.5 py-2.5 text-[13px] font-medium text-[#17171A]"
              >
                {item}
              </li>
            ))}
          </ul>

          <p className="gl-body-sm text-[#62626A]">
            Available with eligible subscription plans.
          </p>
        </div>

        <div className="lg:col-span-7">
          <figure className="gl-media-frame bg-[#F7F7F5]">
            <img
              src="/landing/member-portal-mobile.webp"
              alt="GymOS Member Portal on mobile displaying active membership, workout plans, attendance history, and online renewals"
              width="900"
              height="960"
              loading="lazy"
              className="mx-auto block h-auto max-h-[540px] w-auto object-contain"
            />
          </figure>
        </div>
      </div>
    </section>
  );
}
