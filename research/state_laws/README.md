# State laws on pro wrestling

**These files are the record of the first load.** The 17 states here were
loaded into the database by migration `0016_state_laws_data.sql` (Kaneo
WBK-404) and show on the site under Laws. New research on any state is
written to the database through the MCP `laws` namespace, as the
`pwr-research` skill describes. Do not add or edit files here.

One file per state. Each file lists the laws that governed professional
wrestling in that state from the first statute through the territorial era
(to about 1990), with the body that enforced them.

Pilot states, researched 2026-12-20 (Kaneo WBK-400): Texas, California,
Washington, New Mexico.

## Status of an entry

The standard is the one in `.claude/skills/pwr-research/SKILL.md`.

- **verified**: the enacted text was read in one primary source (a session
  law volume, an official code, a court opinion or an attorney general
  opinion that quotes the statute), or the same fact was read in two
  secondary sources.
- **unverified**: anything else, including a fact found in one secondary
  source and a fact recalled without a source.

When sources disagree, both versions are kept, each with its source.

## Layout of a state file

```markdown
# <State>: laws on pro wrestling, <first year> to 1990

## Timeline
| Year | Law | Change | Status |

## Regulators
| Body | Years | Parent agency | Source |

## Laws
### <Year>: <short name>
- **Citation:** session law (volume, chapter, page) and code section
- **Effective:** date
- **Provisions:** licensing, taxes on receipts, bonds, bans, how wrestling
  is defined (contest or exhibition), physicians, age limits, television,
  penalties
- **Source:** URL, class (primary or secondary), page read
- **Status:** verified or unverified
- **Disagreement:** the other version and its source, when one exists

## Court cases and attorney general opinions
## Open questions
## Sources consulted
| URL | What it is | Class | Read on |
```
