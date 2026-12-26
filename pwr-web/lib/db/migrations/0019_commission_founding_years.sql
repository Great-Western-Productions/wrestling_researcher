-- Data only. Founding years for athletic commissions, and the correction of
-- Portland's row, which held 1987, its last year, as its first (WBK-414).
-- Each update must match exactly one row; otherwise the migration stops and
-- nothing is written.
DO $mig$
DECLARE n integer;
BEGIN
  -- Oregon: Portland's commission began in 1917 and ended in September 1987.
  UPDATE state_regulators
     SET years_text = 'September 1917 to September 1987',
         from_year = 1917,
         to_year = 1987,
         reach = 'City of Portland. Mayor George L. Baker''s appointment of the first five members was reported September 11, 1917, and the council gave the commission legal force by ordinance on December 12, 1917. Reports from 1917 to 1921 name boxing alone. State law put wrestling under the municipal commissions in 1929.',
         source_text = source_text || E'\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1917-09-11/ed-1/seq-12/ocr/ (primary; Morning Oregonian, September 11, 1917, p. 12)\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1917-12-13/ed-1/seq-14/ocr/ (primary; Morning Oregonian, December 13, 1917)\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1921-03-02/ed-1/seq-12/ocr/ (primary; Morning Oregonian, March 2, 1921, p. 12)',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'OR' AND body LIKE 'Portland Boxing and Wrestling Commission%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Portland regulator: expected 1 row, matched %', n; END IF;

  INSERT INTO state_laws (state, kind, position, heading, short_name, year_label, year_from, citation, effective_text, provisions, source_text, status, status_note, disagreement)
  VALUES (
    'OR', 'city',
    (SELECT COALESCE(MAX(position), 0) + 1 FROM state_laws WHERE state = 'OR' AND kind = 'city'),
    '1917: Portland boxing commission', 'Portland boxing commission', '1917', 1917,
    'City of Portland ordinance No. 32925, as amended by ordinance No. 33562, passed by the council December 12, 1917.',
    'The appointment of the five members was reported September 11, 1917. The article does not give the day it was made. The council passed the amending ordinance on December 12, 1917.',
    E'• Members: Mayor George L. Baker named five men as a commission over boxing in the city: Frank E. Watkins, chairman; Walter B. Honeyman, treasurer; Max H. Houser; Dr. S. M. Gellert; and George R. Henry.\n• Ordinance: the December 1917 measure placed control of boxing in the hands of the commission. The mayor told the council it changed nothing in practice "except to make the regulations law".\n• State law: the commission is older than the 1919 state act that authorized municipal boxing commissions (see 1919).\n• Wrestling: not named in the reports read from 1917 to 1921. State law put wrestling under the municipal commissions in 1929.',
    E'https://oregonnews.uoregon.edu/lccn/sn83025138/1917-09-11/ed-1/seq-12/ocr/ (primary; Morning Oregonian, September 11, 1917, p. 12, "Boxing Body Is Named")\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1917-12-13/ed-1/seq-14/ocr/ (primary; Morning Oregonian, December 13, 1917, "Boxing Ordinance Is Passed")\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1921-03-02/ed-1/seq-12/ocr/ (primary; Morning Oregonian, March 2, 1921, p. 12, printing the city attorney''s opinion)\nhttps://oregonnews.uoregon.edu/lccn/sn83025138/1919-01-11/ed-1/seq-16/ocr/ (primary; Morning Oregonian, January 11, 1919, p. 16)',
    'verified_in_part',
    'verified for the 1917 appointments, the December 12, 1917 vote and the ordinance numbers, from newspaper reports. The text of both ordinances and the date of No. 32925 were not found.',
    'The January 11, 1919 article says the members were appointed "about one year ago", which is looser than the September 1917 report. The 1921 opinion gives the 1919 state act as the authority for an ordinance passed in 1917.'
  );

  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'OR', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'OR') + v.i, v.ref, v.description, 'primary', '2026-12-26'
    FROM (VALUES
      (1, 'https://oregonnews.uoregon.edu/lccn/sn83025138/1917-09-11/ed-1/seq-12/ocr/', 'Morning Oregonian, September 11, 1917, p. 12: the first members of the Portland boxing commission (scan text)'),
      (2, 'https://oregonnews.uoregon.edu/lccn/sn83025138/1917-12-13/ed-1/seq-14/ocr/', 'Morning Oregonian, December 13, 1917: the council passes the boxing ordinance (scan text)'),
      (3, 'https://oregonnews.uoregon.edu/lccn/sn83025138/1919-01-11/ed-1/seq-16/ocr/', 'Morning Oregonian, January 11, 1919, p. 16: the Portland Boxing Commission before the 1919 act (scan text)'),
      (4, 'https://oregonnews.uoregon.edu/lccn/sn83025138/1921-03-02/ed-1/seq-12/ocr/', 'Morning Oregonian, March 2, 1921, p. 12: city attorney''s opinion on the municipal boxing commission (scan text)')
    ) AS v(i, ref, description);

  -- Arizona: a named source for chapter 97, still not read.
  UPDATE state_laws
     SET citation = 'Laws 1958, chapter 97 (unverified). Codified as A.R.S. Title 5, chapter 2, article 2, beginning at s. 5-221.',
         status_note = status_note || ' Chapter 97 comes from search summaries of the Arizona State Library agency history, https://azlibrary.gov/agency-history/2143, which refused automated access (HTTP 403), so the page was not read.',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'AZ' AND kind = 'law' AND heading = '1958: Arizona State Athletic Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Arizona 1958 act: expected 1 row, matched %', n; END IF;

  UPDATE state_law_notes
     SET body = replace(body, 'A search tool summary gave "Chapter 97" with no source; that number is unconfirmed.', 'Search summaries of the Arizona State Library agency history (https://azlibrary.gov/agency-history/2143) give chapter 97. The page refused automated access, so that number is unconfirmed.')
   WHERE state = 'AZ' AND section = 'open_question' AND body LIKE '%"Chapter 97" with no source%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Arizona chapter note: expected 1 row, matched %', n; END IF;

  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  VALUES ('AZ', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_sources WHERE state = 'AZ'),
    'https://azlibrary.gov/agency-history/2143', 'Arizona State Library agency history of the Athletic Commission', 'secondary', 'not read (HTTP 403)');

  -- Louisiana: a second source for the 1936 commission.
  UPDATE state_laws
     SET source_text = source_text || E'\nhttps://nolacityarchives.org/2023/12/05/louisiana-sporting-firsts/ (secondary; New Orleans city archives, citing the Department of State print of the act)',
         status = 'verified_in_part',
         status_note = 'verified for the act number, the year and the creation of the commission, from two secondary sources. Its powers rest on the Attorney General''s letter reprinted in the thesis. The session law was not found online.',
         disagreement = 'The letter as reprinted calls the body a State Athletic Association. The New Orleans city archives, later opinions and wrestling reports call it the Athletic Commission.',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'LA' AND kind = 'law' AND heading = '1936: State athletic commission act covering wrestling';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Louisiana 1936 act: expected 1 row, matched %', n; END IF;

  UPDATE state_regulators
     SET reach = replace(reach, 'Its start in 1936 rests on one secondary source.', 'Its creation by Act 279 of 1936 rests on two secondary sources, one of which calls it the first Athletic Commission.'),
         source_text = source_text || E'\nhttps://nolacityarchives.org/2023/12/05/louisiana-sporting-firsts/ (secondary)',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'LA' AND body = 'State Athletic Commission' AND from_year = 1936;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Louisiana 1936 regulator: expected 1 row, matched %', n; END IF;

  UPDATE state_law_notes
     SET body = replace(body, 'Act 279 of 1936 and Act 110 of 1942 rest on one letter reprinted in a 1947 thesis.', 'Act 279 of 1936 rests on two secondary sources, and Act 110 of 1942 on one letter reprinted in a 1947 thesis.')
   WHERE state = 'LA' AND heading = 'The 1936 and 1942 acts';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Louisiana 1936 note: expected 1 row, matched %', n; END IF;

  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  VALUES ('LA', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_sources WHERE state = 'LA'),
    'https://nolacityarchives.org/2023/12/05/louisiana-sporting-firsts/', 'New Orleans city archives on Act 279 of 1936 and the first Athletic Commission', 'secondary', '2026-12-26');

  -- Washington: the day the 1933 act took effect.
  UPDATE state_regulators
     SET years_text = 'June 7, 1933 to May 19, 1981',
         source_text = source_text || E'\nhttps://archive.org/download/walaw-session-laws-1933/1933v1_djvu.txt (primary; the volume''s note on when acts of the session took effect)',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'WA' AND from_year = 1933 AND body LIKE 'State Athletic Commission%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Washington 1933 regulator: expected 1 row, matched %', n; END IF;
END
$mig$;
