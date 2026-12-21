// Synthetic dataset shared by the performance and load harnesses: 20,000 jobs,
// 400 companies, 40,000 applications, 5,000 candidates, 6,000 notifications.
// Disposable database only (the `sql` helper refuses anything else).
import { sql } from "../../e2e/support/env";

const SKILL_NAMES =
  "array['React','TypeScript','PostgreSQL','Node.js','Python','Figma','Kubernetes','Go','Java','Docker','GraphQL','Rust']";

const SEED_SQL: string[] = [
  `create extension if not exists pg_stat_statements`,
  `insert into "user"(id,name,email,"emailVerified",role,"accountStatus","moderationVersion","preferredLocale","createdAt","updatedAt")
   select 'seed-r-'||g,'Seed Recruiter '||g,'seed-r-'||g||'@perf.example.test',true,'RECRUITER'::"Role",'ACTIVE'::"UserAccountStatus",1,'EN'::"AppLocale",now(),now()
   from generate_series(1,40) g`,
  `insert into "user"(id,name,email,"emailVerified",role,"accountStatus","moderationVersion","preferredLocale","createdAt","updatedAt")
   select 'seed-u-'||g,'Seed Candidate '||g,'seed-u-'||g||'@perf.example.test',true,'CANDIDATE'::"Role",'ACTIVE'::"UserAccountStatus",1,'EN'::"AppLocale",now() - (g||' minutes')::interval,now()
   from generate_series(1,5000) g`,
  `insert into skill(id,name,"normalizedName","createdAt")
   select 'seed-s-'||g,
          case when g<=12 then (${SKILL_NAMES})[g] else 'Skill '||g end,
          lower(case when g<=12 then (${SKILL_NAMES})[g] else 'Skill '||g end), now()
   from generate_series(1,300) g`,
  `insert into company(id,name,slug,tagline,description,industry,headquarters,"websiteUrl","companySize","foundedYear","isPublished","moderationStatus","moderationVersion","createdAt","updatedAt")
   select 'seed-c-'||g,'Seed Company '||g,'seed-company-'||g,'Tagline '||g,'Synthetic company '||g||' used for measurement only.','Software','Baku','https://c'||g||'.example.test','ELEVEN_TO_FIFTY'::"CompanySize",2015+(g%8),true,'VISIBLE'::"ContentModerationStatus",1,now(),now()
   from generate_series(1,400) g`,
  `insert into job(id,"companyId",title,slug,summary,description,responsibilities,requirements,location,"employmentType","workplaceType","experienceLevel",status,"moderationStatus","moderationVersion","publishedAt","createdAt","updatedAt")
   select 'seed-j-'||g,'seed-c-'||((g%400)+1),
          (array['Frontend Engineer','Backend Engineer','Data Analyst','Product Designer','DevOps Engineer','QA Engineer','Engineering Manager','Support Specialist'])[(g%8)+1]||' '||g,
          'seed-job-'||g,'Summary for role '||g,repeat('Description text for role '||g||'. ',12),repeat('Responsibility. ',6),repeat('Requirement. ',6),
          (array['Baku','Istanbul','Remote','Ankara','Tbilisi','Berlin'])[(g%6)+1],
          (array['FULL_TIME','PART_TIME','CONTRACT','INTERNSHIP'])[(g%4)+1]::"EmploymentType",
          (array['ONSITE','HYBRID','REMOTE'])[(g%3)+1]::"WorkplaceType",
          (array['ENTRY','JUNIOR','MID','SENIOR','LEAD'])[(g%5)+1]::"ExperienceLevel",
          (case when g%10=0 then 'DRAFT' when g%10=1 then 'CLOSED' else 'PUBLISHED' end)::"JobStatus",'VISIBLE'::"ContentModerationStatus",1,
          now() - ((g%180)||' days')::interval - ((g%1440)||' minutes')::interval, now() - ((g%200)||' days')::interval, now()
   from generate_series(1,20000) g`,
  `insert into job_skill("jobId","skillId","createdAt")
   select 'seed-j-'||g,'seed-s-'||(((g*k)%300)+1),now() from generate_series(1,20000) g, generate_series(1,3) k on conflict do nothing`,
  `insert into candidate_profile(id,"userId",headline,location,"createdAt","updatedAt")
   select 'seed-p-'||g,'seed-u-'||g,'Headline '||g,'Baku',now(),now() from generate_series(1,5000) g`,
  `insert into candidate_skill("candidateProfileId","skillId","createdAt")
   select 'seed-p-'||g,'seed-s-'||(((g*k)%300)+1),now() from generate_series(1,5000) g, generate_series(1,3) k on conflict do nothing`,
  `insert into job_application(id,"jobId","candidateId",status,"submittedAt","createdAt","updatedAt")
   select 'seed-a-'||g,'seed-j-'||((g%20000)+1),'seed-u-'||(((g*13+g/20000)%5000)+1),
          (array['SUBMITTED','UNDER_REVIEW','INTERVIEW','OFFER','HIRED','REJECTED','WITHDRAWN'])[(g%7)+1]::"ApplicationStatus",
          now() - ((g%90)||' days')::interval, now() - ((g%90)||' days')::interval, now()
   from generate_series(1,40000) g on conflict do nothing`,
];

export async function seedDataset(ids: {
  recruiterId: string;
  candidateId: string;
}) {
  for (const statement of SEED_SQL) await sql(statement);
  // The measured recruiter owns the first 30 seeded companies (about 1,500 jobs).
  await sql(
    `insert into company_membership(id,"userId","companyId",role,"createdAt","updatedAt")
     select 'seed-m-'||g,$1,'seed-c-'||g,'OWNER'::"CompanyMembershipRole",now(),now() from generate_series(1,30) g`,
    [ids.recruiterId],
  );
  await sql(
    `insert into company_membership(id,"userId","companyId",role,"createdAt","updatedAt")
     select 'seed-mo-'||g,'seed-r-'||((g%40)+1),'seed-c-'||g,'OWNER'::"CompanyMembershipRole",now(),now() from generate_series(31,400) g`,
  );
  for (const [recipient, prefix] of [
    [ids.candidateId, "c"],
    [ids.recruiterId, "r"],
  ]) {
    await sql(
      `insert into notification(id,"recipientUserId",type,title,message,href,"dedupeKey","createdAt")
       select 'seed-n-'||$2||g,$1,'APPLICATION_STATUS_CHANGED'::"NotificationType",'Update '||g,'Synthetic notification '||g,'/candidate/applications','seed-n-'||$2||g,now() - (g||' minutes')::interval
       from generate_series(1,3000) g`,
      [recipient, prefix],
    );
  }
  // The measured candidate has real applications on seeded jobs.
  await sql(
    `insert into job_application(id,"jobId","candidateId",status,"submittedAt","createdAt","updatedAt")
     select 'seed-pa-'||g,'seed-j-'||(g*3+2),$1,'SUBMITTED'::"ApplicationStatus",now(),now(),now() from generate_series(1,60) g on conflict do nothing`,
    [ids.candidateId],
  );
  await sql(`analyze`);
}
