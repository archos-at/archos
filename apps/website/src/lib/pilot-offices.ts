interface PilotOffice {
  src: string;
  alt: string;
  height: number;
  href?: string;
}

export const PILOT_OFFICES: PilotOffice[] = [
  { src: '/media/pilot-office-gerner-gerner-plus.svg', alt: 'Gerner Gerner Plus', height: 56, href: 'https://gernergernerplus.com/' },
  { src: '/media/pilot-office-zz-architecture.svg', alt: 'Z/Z architecture', height: 52 },
  { src: '/media/pilot-office-feld72.svg', alt: 'feld72', height: 44, href: 'https://feld72.at/' },
  { src: '/media/pilot-office-bewe-emp.svg', alt: 'bewe em.p', height: 60 },
];
