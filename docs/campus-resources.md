# Campus resources & "I'm worried about my Pal" (migration 023)

**Resources.** `school_resources` holds per-school rows (`school_domain` = the school's normalised domain, e.g. `school.edu`) plus global defaults (`school_domain` null; real public national lines only). Students call `get_my_resources()`, which resolves the caller's school from their own `users.school_domain` server-side and returns school rows first, then global. No school rows are seeded: admins add real contacts in Admin → Campus resources & care, or via CSV.

**CSV import** (`admin_import_resources_csv`, Admin → Resources → CSV import). Header row required; columns `school_domain,kind,name,phone,text_number,text_keyword,url,hours,notes` (any order; `kind` and `name` required). `kind`: counseling, crisis_line, campus_police, health_services, title_ix, ombuds, other. Each row needs a phone, text number or https url. Quote fields containing commas (`"a, b"`, `""` for a quote); no multi-line fields; max 500 rows. Rows matching school + kind + name are updated. All-or-nothing: a bad row aborts with `row N: reason`.

```
school_domain,kind,name,phone,text_number,text_keyword,url,hours,notes
school.edu,counseling,Counseling Center,555-555-0100,,,https://school.example/cc,"Mon-Fri 9-5","After hours: press 2"
```

**Care alerts.** `submit_care_alert(pair_id, concern)` (member of the pair only; 3/hour, 6/day, SQLSTATE PP429). No free text is collected. Admins (`admin_list_care_alerts`) see conversation id, concern category, status and timestamps only, never the reporter, the partner or any school. The partner is never notified. Status: open → in_progress → resolved / dismissed (all audit-logged).

**Linking.** Other surfaces open the screen only through `RESOURCES_ROUTE` in `lib/resources.ts`; add `?handoff=1` (`RESOURCES_HANDOFF_PARAM`) after a crisis card to show "Talk to someone now" with the school counseling line first (else the school crisis line, else 988).
