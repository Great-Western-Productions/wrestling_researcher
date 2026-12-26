-- Data only. Founding years for city commissions and for state agencies that
-- held a first-seen year, with sources (WBK-414). Where no creation date was
-- found, years_text says "by" the first report read and an open question says so.
-- Each update must match exactly one row; otherwise the migration stops and
-- nothing is written.
DO $mig$
DECLARE n integer;
BEGIN
  -- Arizona: a Phoenix boxing commission of 1921, before the 1938 body.
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('AZ', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'AZ'),
    'City Boxing Commission of Phoenix',
    '1921; end date not found',
    1921,
    NULL,
    'City of Phoenix',
    'City of Phoenix, over boxing and wrestling. The city commission named five members in 1921, after the failure of an arena that September. It had refused an American Legion proposal for such a body on October 1, 1919. Whether the athletic commission of 1938 was this body renamed was not established.',
    E'https://archive.org/download/per_arizona-republican_1922-01/per_arizona-republican_1922-01-01_djvu.txt (secondary; Arizona Republican, January 1, 1922)\nhttps://archive.org/details/per_arizona-republican_1919-10 (secondary; October 2, 1919)');
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'AZ', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'AZ') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://archive.org/download/per_arizona-republican_1922-01/per_arizona-republican_1922-01-01_djvu.txt', 'Arizona Republican, January 1, 1922: the city commission named a five-member boxing commission', 'secondary'),
      (2, 'https://archive.org/details/per_arizona-republican_1919-10', 'Arizona Republican, October 2, 1919: the city commission refused a proposed boxing ordinance', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Florida: Miami and Miami Beach both began in 1921. Tampa was seen in 1926.
  UPDATE state_regulators
     SET years_text = '1921 to 1950 (dates seen); this name from 1937',
         from_year = 1921,
         reach = 'City of Miami. The city manager began organizing a Miami Athletic Commission on August 29, 1921, with Mark H. German as chairman, and it was acting by September 8. A March 1930 column describes the Miami boxing commission meeting at city hall under chairman Louis MacReynolds. Reports of 1945 and 1950 also call it the boxing commission. That the bodies of 1930 and 1937 continued the one of 1921 is likely but was not shown.',
         source_text = concat_ws(E'\n', source_text, E'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01262&pagetext=commission (secondary; Miami Daily Metropolis, August 29, 1921)\nhttps://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01305&pagetext=commission (secondary; September 15, 1921)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'FL' AND body = 'Miami Boxing and Wrestling Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Miami: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = '1921 to 1961 (dates seen)',
         from_year = 1921,
         to_year = 1961,
         reach = 'City of Miami Beach. An ordinance creating the commission passed to third reading in late July 1921, and members Meloy, Dickey and Henning were in place by August 30, 1921, when it was called the Miami Beach Wrestling and Boxing Commission. Charley Wheeler had sat on it for more than 20 years by August 1956. A new Athletic Commission was named in September 1961 for two years. A 1962 Louisiana opinion shows a boxing manager filing a 1960 contract with the Miami Beach Athletic Commission, so that name was in use before then. Unbroken existence from 1921 to 1956 was not shown.',
         source_text = concat_ws(E'\n', source_text, E'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01334&pagetext=commission (secondary; Miami Daily Metropolis, July 22, 1921)\nhttps://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01349&pagetext=commission (secondary; July 28, 1921)\nhttps://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01264&pagetext=commission (secondary; August 30, 1921)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'FL' AND body = 'Miami Beach Boxing Commission, later Miami Beach Athletic Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Miami Beach: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'By November 1926 to 1948 (dates seen)',
         from_year = 1926,
         reach = 'Tampa boxing. The commissions reported in November 1926 and October 1927 were named by officers of the 116th Field Artillery, and no city act was seen. The Ring of April 1927 says it brought in matchmaker Jim Downing and put him in charge of the local arena. In June 1943 its chairman held up two boxers'' purses. These reports do not mention wrestling, and whether it was the same body as the Tampa Boxing-Wrestling Commission is not known.',
         source_text = concat_ws(E'\n', source_text, E'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020296&vid=01692&pagetext=commission (secondary; Tampa Morning Tribune, November 3, 1926)\nhttps://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020296&vid=01743&pagetext=commission (secondary; October 19, 1927)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'FL' AND body = 'Tampa Boxing Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Tampa: expected 1 row, matched %', n; END IF;
  UPDATE state_law_notes
     SET body = 'The text of the Tampa, Miami, Miami Beach and Orlando commission ordinances was not found, nor when each body stopped supervising wrestling. The day the Miami Beach council passed its 1921 ordinance was not read. When the Tampa and Orlando commissions were created is unknown: a 1938 opinion mentions earlier Orlando ordinances without dates. Title and full-text searches of the Internet Archive for Tampa and Miami codes and commission rules of the 1930s found only news mentions of the commissions.'
   WHERE state = 'FL' AND heading = 'City ordinances';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Florida note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'FL', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'FL') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01262&pagetext=commission', 'Miami Daily Metropolis, August 29, 1921: a Miami athletic commission being organized', 'secondary'),
      (2, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01305&pagetext=commission', 'Miami Daily Metropolis, September 15, 1921, editorial page: the city athletic commission', 'secondary'),
      (3, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01334&pagetext=commission', 'Miami Daily Metropolis, July 22, 1921: a boxing and wrestling commission proposed for Miami Beach', 'secondary'),
      (4, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01349&pagetext=commission', 'Miami Daily Metropolis, July 28, 1921: the Miami Beach ordinance at third reading', 'secondary'),
      (5, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020298&vid=01264&pagetext=commission', 'Miami Daily Metropolis, August 30, 1921: members of the Miami Beach commission', 'secondary'),
      (6, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020296&vid=01692&pagetext=commission', 'Tampa Morning Tribune, November 3, 1926, p. 15: boxing commission named', 'secondary'),
      (7, 'https://api.patron.uflib.ufl.edu/pagetext?bibid=AA00020296&vid=01743&pagetext=commission', 'Tampa Morning Tribune, October 19, 1927, p. 9: new boxing commission named', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Georgia: the State Boxing Commission dates from 1983; Atlanta was seen earlier.
  UPDATE state_regulators
     SET years_text = '1983 to 2001',
         from_year = 1983,
         reach = 'Statewide, over professional boxing, kick boxing and contact karate. No power over wrestling was found. Its code chapter was enacted by Ga. L. 1983, p. 941. That the 1983 act itself created the commission is an inference, since the act was not read.',
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/download/gov.ga.ocga.2024/T31%20(V23)%202019.txt (primary; editor''s note to chapter 31-31)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'GA' AND body = 'State Boxing Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Georgia state: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'By December 1940 to the mid 1970s',
         from_year = 1940,
         reach = 'City of Atlanta. Named in the 1941 city budget, printed December 30, 1940. Licences for wrestlers and referees in the mid 1970s, by one secondary account. Start and end dates not found.',
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/details/per_atlanta-constitution_1940-12-30_73_199 (secondary; Atlanta Constitution, December 30, 1940)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'GA' AND body = 'Atlanta Athletic Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Atlanta Athletic: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'By May 1924 to at least 1937',
         source_text = concat_ws(E'\n', source_text, 'https://gahistoricnewspapers.galileo.usg.edu/lccn/2022239691/1924-05-23/ed-1/seq-4/ (secondary; May 23, 1924)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'GA' AND body = 'Atlanta Boxing Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Atlanta Boxing: expected 1 row, matched %', n; END IF;
  UPDATE state_law_notes
     SET body = 'An ordinance for an Atlanta boxing commission was offered in council in March 1913; whether it passed was not found. The commission was acting by May 1924, and its creation date is unknown. The ordinances behind it, the permit rule at issue in 1946 and the mid 1970s licences were not found, nor the date city control of wrestling ended. When the Savannah commission was created is also unknown.'
   WHERE state = 'GA' AND heading = 'Atlanta ordinances';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Georgia note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'GA', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'GA') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://gahistoricnewspapers.galileo.usg.edu/lccn/sn89053729/1913-03-03/ed-1/seq-1/', 'Atlanta Georgian, March 3, 1913, p. 1: ordinance for a boxing commission offered in council', 'secondary'),
      (2, 'https://gahistoricnewspapers.galileo.usg.edu/lccn/2022239691/1924-05-23/ed-1/seq-4/', 'Georgia newspaper, May 23, 1924, p. 4: the Atlanta Boxing Commission announces a meeting', 'secondary'),
      (3, 'https://archive.org/details/per_atlanta-constitution_1940-12-30_73_199', 'Atlanta Constitution, December 30, 1940: 1941 city budget naming the Athletic Commission', 'secondary'),
      (4, 'https://archive.org/download/gov.ga.ocga.2024/T31%20(V23)%202019.txt', 'Official Code of Georgia, title 31: editor''s note on chapter 31-31', 'primary')
    ) AS v(i, ref, description, source_class);

  -- Illinois: the 1967 act and the 1988 change of department name.
  UPDATE state_regulators
     SET years_text = '1967 to December 31, 1987',
         to_year = 1987,
         reach = 'Administered the Athletic Exhibitions Registration Act, approved July 31, 1967, covering boxing matches and wrestling exhibitions. The State Boxing and Wrestling Board sat in this department by 1987. The Athletic Commission name lasted after 1967: the 1969-70 Blue Book describes it as part of the department.',
         source_text = concat_ws(E'\n', source_text, 'http://www.idaillinois.org/digital/collection/bb/id/40107 (secondary; Illinois Blue Book 1987-88, p. 251)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'IL' AND body = 'Department of Registration and Education';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Illinois R and E: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'January 1, 1988 to 2001',
         from_year = 1988,
         reach = 'Registered wrestling promoters and issued permits. The board advised the Director. This was the Department of Registration and Education under a new name, by P.A. 85-225. The board is older than 1988, and its creation date was not confirmed.',
         source_text = concat_ws(E'\n', source_text, 'https://www.law.cornell.edu/regulations/illinois/title-2/part-1325 (secondary; rules note on the change of department)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'IL' AND body = 'Department of Professional Regulation, with the State Boxing and Wrestling Board';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Illinois DPR: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_notes (state, section, position, heading, body)
  VALUES ('IL', 'open_question', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_notes WHERE state = 'IL'), 'State Boxing and Wrestling Board', 'When the board was created is not confirmed. It may date from the Professional Boxing and Wrestling Act, P.A. 82-522, effective October 1, 1981; the original print of that act was not read.');
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'IL', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'IL') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://www.law.cornell.edu/regulations/illinois/title-2/part-1325', 'Illinois rules, title 2, part 1325: transfer to the Department of Professional Regulation, effective January 1, 1988', 'secondary'),
      (2, 'http://www.idaillinois.org/digital/collection/bb/id/40107', 'Illinois Blue Book 1987-88, p. 251: the State Boxing and Wrestling Board under Registration and Education', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Kansas: appointed members replaced the college athletic directors in 1976.
  UPDATE state_regulators
     SET years_text = '1925 to 1976 (end year from a search extract)',
         to_year = 1976,
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'KS' AND body LIKE 'Athletic Commission (the athletic directors%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Kansas first: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = '1976 (from a search extract) to July 1, 1979',
         from_year = 1976,
         reach = 'A search extract of the commission''s own report says Senate Bill 151 of 1976 ended the commission of three athletic directors and set up seven members. The report and the act were not read. The body is confirmed by May 12, 1978.',
         source_text = concat_ws(E'\n', source_text, 'https://kgi.contentdm.oclc.org/digital/api/collection/p16884coll120/id/12/download (seen only as a search extract; the site refused direct reading)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'KS' AND body = 'Athletic Commission (seven appointed members)';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Kansas second: expected 1 row, matched %', n; END IF;
  UPDATE state_law_notes
     SET body = 'A search extract of the commission''s report gives 1976 (Senate Bill 151) as the year the three athletic directors gave way to seven appointed members. Laws 1976, ch. 340, in the code''s history note, is the likely act; it was not read. The Kansas City Chiefs 1974 media guide says Jack Steadman joined the commission the previous July, which does not fit a board of athletic directors alone, so Laws 1973, ch. 314 and Laws 1974, ch. 348, s. 59 should be read as well.'
   WHERE state = 'KS' AND section = 'open_question' AND body LIKE 'The year the three athletic directors gave way%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Kansas note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'KS', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'KS') + v.i, v.ref, v.description, v.source_class, 'not read (HTTP 403; search extract only)'
    FROM (VALUES
      (1, 'https://kgi.contentdm.oclc.org/digital/api/collection/p16884coll120/id/12/download', 'Athletic Commission biennial report, on Senate Bill 151 of 1976', 'primary')
    ) AS v(i, ref, description, source_class);

  -- Missouri: the department and its athletics office date from the 1974 reorganization.
  UPDATE state_regulators
     SET years_text = '1927 to May 2, 1974',
         reach = 'All boxing, sparring and wrestling exhibitions with paid admission. The end date is the day the state reorganization act took effect; the clause on the commission was read only in a later reprint. State budgets went on using the commission name for some years.',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'MO' AND body = 'Missouri State Athletic Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Missouri commission: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'May 2, 1974 to 1983',
         from_year = 1974,
         reach = 'Boxing, sparring and wrestling exhibitions. The state reorganization act moved the athletic commission into this department. The fiscal 1976 budget calls the unit the State Athletic Commission, Division of Athletics; the name Office of Athletics is first seen in the fiscal 1977 budget. The department director held the power by the 1982 supplement.',
         source_text = concat_ws(E'\n', source_text, E'https://hallapproved.com/mo/cases/supreme/1975/5220280 (primary; opinion giving May 2, 1974 as the effective date)\nhttps://archive.org/download/1976MOBudget/1976MOBudget_djvu.txt (primary)\nhttps://archive.org/download/1977MOBudget/1977MOBudget_djvu.txt (primary)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'MO' AND body = 'Office of Athletics under the Department of Consumer Affairs, Regulation and Licensing';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Missouri office: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'MO', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'MO') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://hallapproved.com/mo/cases/supreme/1975/5220280', 'State ex inf. Danforth v. Butler (Mo. 1975): the reorganization act took effect May 2, 1974', 'primary'),
      (2, 'https://archive.org/download/1976MOBudget/1976MOBudget_djvu.txt', 'Missouri budget, fiscal 1976: State Athletic Commission, Division of Athletics', 'primary'),
      (3, 'https://archive.org/download/1977MOBudget/1977MOBudget_djvu.txt', 'Missouri budget, fiscal 1977: Office of Athletics', 'primary')
    ) AS v(i, ref, description, source_class);

  -- Nebraska: the Health row held 1957, its last year, as its first.
  UPDATE state_regulators
     SET years_text = 'By January 1942 to 1957',
         from_year = 1942,
         to_year = 1957,
         reach = 'An attorney general opinion of January 28, 1942 on the State Boxing Commission is addressed to the director of the Department of Health. This was a transfer of the division created in 1921. The act was not found.',
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/download/rep-neb-atty-gen/1939-1942_djvu.txt (primary; opinion of January 28, 1942)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'NE' AND body LIKE 'Department of Health, Division of Athletics%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Nebraska Health: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = '1921 to an unfixed year before 1942',
         reach = 'Created by the legislature of 1921, by the Nebraska Blue Books of 1926, 1930 and 1936.',
         source_text = concat_ws(E'\n', source_text, 'https://usgennet.org/usa/ne/topic/resources/OLLibrary/Blue_Book/1936/pages/bb360196.htm (primary; Nebraska Blue Book 1936)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'NE' AND body LIKE 'Department of Public Welfare, Division of Athletics%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Nebraska Welfare: expected 1 row, matched %', n; END IF;
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('NE', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'NE'),
    'State sheriff, as athletic commissioner',
    '1933 to at least 1936',
    1933,
    NULL,
    NULL,
    'By the 1936 Blue Book, the legislature of 1933 put the money collected under the boxing and wrestling law under the supervision of the state sheriff as athletic commissioner. The act was not read, and the end date was not found.',
    'https://usgennet.org/usa/ne/topic/resources/OLLibrary/Blue_Book/1936/pages/bb360196.htm (primary; Nebraska Blue Book 1936)');
  UPDATE state_law_notes
     SET body = 'The year and the act that moved boxing and wrestling to the Department of Health. The 1936 Blue Book puts the state sheriff in charge as athletic commissioner under a 1933 law, and Health had the work by January 1942, so it did not pass straight from Public Welfare. Laws 1933 c. 149 reorganized the executive departments and is one candidate for the first change; it was not read. The R.S. 1943 text of ch. 71, art. 12 (ss. 71-1201 to 71-1215) and its source notes were not read.'
   WHERE state = 'NE' AND section = 'open_question' AND body LIKE 'The year and the act that moved boxing and wrestling%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Nebraska note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'NE', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'NE') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://usgennet.org/usa/ne/topic/resources/OLLibrary/Blue_Book/1936/pages/bb360196.htm', 'Nebraska Blue Book 1936: the athletics division and the state sheriff as athletic commissioner', 'primary'),
      (2, 'https://archive.org/download/rep-neb-atty-gen/1939-1942_djvu.txt', 'Report of the Attorney General 1939-1942: opinion of January 28, 1942 to the Department of Health', 'primary')
    ) AS v(i, ref, description, source_class);

  -- Ohio: city commissions with their founding or first-seen years.
  UPDATE state_regulators
     SET years_text = '1916; still in charge of wrestling after 1981',
         from_year = 1916,
         reach = 'Boxing and wrestling. After 1981, professional wrestling and amateur boxing only. Mayor Harry L. Davis appointed the commission that took charge of boxing in 1916. Mayor Newton D. Baker had named one in November 1914 that drafted rules and never issued a permit. The date wrestling was added was not found.',
         source_text = concat_ws(E'\n', source_text, E'https://case.edu/ech/articles/b/boxing-wrestling (secondary)\nhttps://archive.org/details/santa-ana-register-1916-01-13 (secondary; Santa Ana Register, January 13, 1916, p. 12)\nhttps://archive.org/download/09newtonbakerscrapbook19131914/15%20-%20Newton%20Baker%20Scrapbook%201915_djvu.txt (secondary; late 1915 newspaper clipping)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'OH' AND body = 'Cleveland Boxing and Wrestling Commission';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Cleveland: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = '1910s to 1980s, dates vary by city',
         from_year = 1912,
         reach = 'Wrestling inside each municipality. Commissions were found for Cleveland, Newburgh Heights, Cincinnati, Columbus and Toledo, each listed below. The early reports name boxing alone, apart from Newburgh Heights.',
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'OH' AND body = 'City boxing and wrestling commissions';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Ohio cities: expected 1 row, matched %', n; END IF;
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('OH', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'OH'),
    'Cincinnati Boxing Commission, later Boxing and Wrestling Commission',
    'By August 1912; creation date not found',
    1912,
    NULL,
    'City of Cincinnati',
    'City of Cincinnati. It was settling a dispute by August 27, 1912. A 1914 report says the mayor appointed it.',
    'https://gahistoricnewspapers.galileo.usg.edu/lccn/sn89053729/1912-08-27/ed-2/seq-11/ (secondary; Atlanta Georgian, August 27, 1912)');
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('OH', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'OH'),
    'Toledo Municipal Boxing Commission',
    '1914; end date not found',
    1914,
    NULL,
    'City of Toledo',
    'City of Toledo. Rev. A. E. Jones accepted Mayor Keller''s invitation to head it on March 4, 1914. The order creating it was not found, so it may be slightly older.',
    'https://archive.org/details/rushville-daily-republican-1914-03-04 (secondary; March 4, 1914)');
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('OH', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'OH'),
    'Columbus Boxing Commission',
    'By January 1915; creation date not found',
    1915,
    NULL,
    'City of Columbus',
    'City of Columbus. It was suspending boxers in the first week of January 1915.',
    'https://gahistoricnewspapers.galileo.usg.edu/lccn/sn89053729/1915-01-06/ed-2/seq-5/ (secondary; Atlanta Georgian, January 6, 1915)');
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('OH', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'OH'),
    'Village Boxing and Wrestling Commission, Newburgh Heights',
    'May 1928; end date not found',
    1928,
    NULL,
    'Village of Newburgh Heights',
    'Boxing and wrestling exhibitions in the village. The council adopted Ordinance No. 699 in May 1928, repealed the earlier ordinances and named its own members the commission.',
    'https://hallapproved.com/oh/cases/appeals/1929/3949867/ (primary; Village of Newburgh Heights v. Tegg, Ohio App. 1929)');
  INSERT INTO state_law_notes (state, section, position, heading, body)
  VALUES ('OH', 'open_question', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_notes WHERE state = 'OH'), 'When the city commissions began', 'The creation dates of the Cincinnati and Columbus commissions were not found, nor the Cleveland and Toledo ordinances. The years given for Cincinnati and Columbus are the first reports read.');
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'OH', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'OH') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://case.edu/ech/articles/b/boxing-wrestling', 'Encyclopedia of Cleveland History, Boxing and Wrestling: Mayor Davis and the first boxing commission', 'secondary'),
      (2, 'https://archive.org/details/santa-ana-register-1916-01-13', 'Santa Ana Register, January 13, 1916, p. 12: Billy Evans appointed to the Cleveland commission', 'secondary'),
      (3, 'https://archive.org/download/09newtonbakerscrapbook19131914/15%20-%20Newton%20Baker%20Scrapbook%201915_djvu.txt', 'Newton Baker scrapbook, 1915: the commission named in 1914 never issued a permit', 'secondary'),
      (4, 'https://gahistoricnewspapers.galileo.usg.edu/lccn/sn89053729/1912-08-27/ed-2/seq-11/', 'Atlanta Georgian, August 27, 1912: the Cincinnati boxing commission settles a dispute', 'secondary'),
      (5, 'https://archive.org/details/rushville-daily-republican-1914-03-04', 'Rushville Daily Republican, March 4, 1914: head of the Toledo municipal boxing commission', 'secondary'),
      (6, 'https://gahistoricnewspapers.galileo.usg.edu/lccn/sn89053729/1915-01-06/ed-2/seq-5/', 'Atlanta Georgian, January 6, 1915: suspension by the Columbus Boxing Commission', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Oklahoma: Tulsa was created October 25, 1927.
  INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year, parent_agency, reach, source_text)
  VALUES ('OK', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_regulators WHERE state = 'OK'),
    'Athletic Commission of the City of Tulsa',
    'October 25, 1927; end date not found',
    1927,
    NULL,
    'City of Tulsa',
    'Professional athletic events in Tulsa. The Board of Commissioners created it by Ordinance No. 3253, and it dated its own organization to November 1, 1927. A new ordinance establishing the commission was introduced in March 1935; its passage was not found.',
    'https://www.cityoftulsa.org/media/27919/orr-010581-011577-commission-minutes-1927.pdf (primary; Board of Commissioners minutes, 1927, minute book p. 759)');
  UPDATE state_regulators
     SET years_text = 'Tulsa from 1927; Oklahoma City by September 1931; also seen in 1932, 1943 and 1952',
         from_year = 1927,
         to_year = 1952,
         source_text = concat_ws(E'\n', source_text, 'https://www.legacyofwrestling.com/OKC1931.html (secondary; citing the Oklahoman of September 15 and October 6, 1931)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'OK' AND body LIKE 'City boxing and athletic commissions%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Oklahoma cities: expected 1 row, matched %', n; END IF;
  UPDATE state_law_notes
     SET body = 'The ordinance that created the Oklahoma City commission and its date; the commission was acting by September 14, 1931. Also whether the Oklahoma City or Tulsa commission licensed wrestlers or promoters or took a share of the gate.'
   WHERE state = 'OK' AND section = 'open_question' AND body LIKE 'The ordinances that created the Oklahoma City and Tulsa%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Oklahoma note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'OK', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'OK') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://www.cityoftulsa.org/media/27919/orr-010581-011577-commission-minutes-1927.pdf', 'Tulsa Board of Commissioners minutes, 1927: Ordinance No. 3253 establishing the athletic commission', 'primary'),
      (2, 'https://www.legacyofwrestling.com/OKC1931.html', 'Legacy of Wrestling, Oklahoma City 1931: the city commission in Oklahoman reports', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Pennsylvania: the move to the Department of State took effect January 24, 1956.
  UPDATE state_regulators
     SET years_text = '1937 to January 24, 1956',
         to_year = 1956,
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'PA' AND body = 'State Athletic Commission (Department of Revenue)';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Pennsylvania Revenue: expected 1 row, matched %', n; END IF;
  UPDATE state_regulators
     SET years_text = 'January 24, 1956 to present',
         from_year = 1956,
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/download/legislativejour1955penn_1/legislativejour1955penn_1_djvu.txt (primary; Legislative Journal, the House approval of Reorganization Plan No. 6 of 1955 on January 24, 1956)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'PA' AND body = 'State Athletic Commission (Department of State)';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Pennsylvania State: expected 1 row, matched %', n; END IF;
  DELETE FROM state_law_notes
   WHERE state = 'PA' AND section = 'open_question' AND heading = 'Date of the move to the Department of State';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Pennsylvania note: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'PA', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'PA') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://archive.org/download/legislativejour1955penn_1/legislativejour1955penn_1_djvu.txt', 'Legislative Journal, 1955 session: both houses approve Reorganization Plan No. 6', 'primary'),
      (2, 'https://www.palrb.gov/getfile.cfm?file=resources/preservation-project/PLTIFTOPDF/19001999/1955/0/act/0008.pdf&view=true', 'Act 8 of 1955, s. 7: a plan takes effect when the second house approves it', 'primary')
    ) AS v(i, ref, description, source_class);

  -- Texas: the division was in being by July 1940.
  UPDATE state_regulators
     SET years_text = 'By July 1940; creation date not found',
         from_year = 1940,
         reach = 'No act or order creating the division was found. The Commissioner of Labor Statistics took charge of boxing and wrestling on August 29, 1933. A newspaper of July 7, 1940 names Travis McCall as the division''s head.',
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/download/harlingen-valley-sunday-star-monitor-herald-1940-07-07/harlingen-valley-sunday-star-monitor-herald-1940-07-07_djvu.txt (secondary; July 7, 1940)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'TX' AND body LIKE 'Boxing and Wrestling Division%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Texas division: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'TX', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'TX') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://archive.org/download/harlingen-valley-sunday-star-monitor-herald-1940-07-07/harlingen-valley-sunday-star-monitor-herald-1940-07-07_djvu.txt', 'Valley Sunday Star-Monitor-Herald, July 7, 1940: head of the boxing and wrestling division', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Utah: Salt Lake City was in being by January 1912.
  UPDATE state_regulators
     SET years_text = 'In being by January 1912; creation and end dates not found',
         source_text = concat_ws(E'\n', source_text, 'https://archive.org/details/la-crosse-tribune-1912-01-09 (secondary; La Crosse Tribune, January 9, 1912)'),
         updated_at = CURRENT_TIMESTAMP
   WHERE state = 'UT' AND body LIKE 'Salt Lake City boxing and wrestling commission%';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Salt Lake City: expected 1 row, matched %', n; END IF;
  INSERT INTO state_law_notes (state, section, position, heading, body)
  VALUES ('UT', 'open_question', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_notes WHERE state = 'UT'), 'When the city commissions began', 'When the Salt Lake City commission was created is unknown: a report of January 9, 1912 already mentions the local boxing commissioners. The Ogden commission was probably new when its members were named in October 1920. Utah Digital Newspapers refused automated access.');
  INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on)
  SELECT 'UT', (SELECT COALESCE(MAX(position), 0) FROM state_law_sources WHERE state = 'UT') + v.i, v.ref, v.description, v.source_class, '2026-12-26'
    FROM (VALUES
      (1, 'https://archive.org/details/la-crosse-tribune-1912-01-09', 'La Crosse Tribune, January 9, 1912: the Salt Lake City boxing commissioners', 'secondary')
    ) AS v(i, ref, description, source_class);

  -- Virginia: the 1986 name was a change of name.
  INSERT INTO state_law_notes (state, section, position, heading, body)
  VALUES ('VA', 'open_question', (SELECT COALESCE(MAX(position), 0) + 1 FROM state_law_notes WHERE state = 'VA'), 'When the commission became the board', 'The act that renamed the Virginia Athletic Commission as the Virginia Athletic Board, and its date, were not found. The code said the commission was continued under the new name, so the board of 1986 was not a new body. The change fell between May 27, 1985 and spring 1986.');
END
$mig$;
