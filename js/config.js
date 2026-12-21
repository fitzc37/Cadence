export const STORAGE_KEY = "cadence_planner_v2";
export const LEGACY_KEY = "cadence_planner_v1";

export const FOCUS_PRESETS = [
  { id: "blank", title: "Blank Canvas", desc: "Start empty and add your own tasks" },
  { id: "cyber", title: "Cybersecurity", desc: "Networks, Linux, labs & certs" },
  { id: "swe", title: "Software Engineering", desc: "Languages, projects & systems" },
  { id: "med", title: "Medicine & Pre-Med", desc: "Anatomy, blocks & exams" },
  { id: "business", title: "Business & Finance", desc: "Strategy, accounting & launch" },
  { id: "design", title: "Design & Creative", desc: "UI, portfolio pieces & craft" },
  { id: "law", title: "Law & Policy", desc: "Case law, briefs & mooting" },
  { id: "fitness", title: "Daily Habits & Routines", desc: "Consistency, focus & personal goals" },
  { id: "custom", title: "Something Else", desc: "Define your own path" }
];

export const STARTER_TASKS = {
  cyber: [
    { title: "Networking fundamentals: IP, TCP/UDP, DNS", type: "core" },
    { title: "Capture and inspect packets in Wireshark", type: "practice" },
    { title: "Linux CLI, users, and file permissions lab", type: "practice" },
    { title: "Security principles: CIA triad & access control", type: "core" },
    { title: "Build a virtual home lab with VMs", type: "practice" },
    { title: "Web security: OWASP Top 10 walkthrough", type: "core" },
    { title: "Complete a guided CTF room or log analysis", type: "practice" },
    { title: "Sit certification practice exam & review gaps", type: "milestone" }
  ],
  swe: [
    { title: "Review project requirements and architecture", type: "core" },
    { title: "Set up Git workflow and automated formatting", type: "practice" },
    { title: "Design database schema and API contracts", type: "core" },
    { title: "Build and test a working CRUD feature", type: "practice" },
    { title: "Add authentication and error handling", type: "practice" },
    { title: "Deploy project live and write clear README", type: "milestone" }
  ],
  med: [
    { title: "High-yield anatomy & physiology overview", type: "core" },
    { title: "Active recall flashcard deck review", type: "practice" },
    { title: "Clinical case vignettes & differential notes", type: "practice" },
    { title: "Pharmacology mechanisms summary sheet", type: "core" },
    { title: "Timed block assessment & weak-area review", type: "milestone" }
  ],
  business: [
    { title: "Define problem statement & target audience", type: "core" },
    { title: "Competitor landscape & pricing analysis", type: "practice" },
    { title: "Draft simple 6-month revenue & cost model", type: "practice" },
    { title: "Publish landing page or pitch deck v1", type: "milestone" }
  ],
  design: [
    { title: "Audit 5 reference interfaces for typography & spacing", type: "core" },
    { title: "Create wireframes for a core user flow", type: "practice" },
    { title: "Build reusable component tokens in Figma", type: "practice" },
    { title: "Publish a full case study to your portfolio", type: "milestone" }
  ],
  law: [
    { title: "Read and brief foundational cases for module", type: "core" },
    { title: "Outline statutory framework & exceptions", type: "core" },
    { title: "Draft a timed IRAC practice essay", type: "practice" },
    { title: "Complete mock exam or oral submission prep", type: "milestone" }
  ],
  fitness: [
    { title: "Complete a morning routine and review priorities", type: "core" },
    { title: "Read 20 pages of a focused book", type: "practice" },
    { title: "Plan tomorrow's top 3 priorities before closing", type: "practice" },
    { title: "Review weekly goals and progress milestones", type: "milestone" }
  ]
};

export const PTS = { core: 10, practice: 20, milestone: 40 };
export const TYPE_LABEL = { core: "Priority Task", practice: "Deep Work", milestone: "Milestone" };
