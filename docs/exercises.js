/** @typedef {{slug: string, word: string, pos: string, def: string, sentences: string[],
 * mark: number, prompts: string[]}} WordExercise A word exercise. `mark` is the zero-based example sentence index. */

/** @type {{id: string, number: number, theme: string, words: WordExercise[]}[]} */
export const UNITS = [
  {
    id:"u7", number:7, theme:"Business",
    words:[
      { slug:"confront", word:"confront", pos:"verb", def:"to face a difficult situation or person directly and deal with it",
        sentences:[
          "The regional office had missed its monthly target for the third time running, and nobody wanted to bring it up at the meeting.",
          "Reports were read aloud, numbers were skipped over, and the room stayed quiet.",
          "Then the new operations manager decided to confront the shortfall directly, naming the exact process that had failed.",
          "Her directness surprised the team, but it also broke the silence that had built up for weeks.",
          "By the following Monday, three fixes were already underway."
        ], mark:2,
        prompts:[
          "Write a sentence using confront about a problem you had to deal with directly at work, school, or home.",
          "Write a sentence using confront in a situation involving another person, not a process or a problem."
        ]
      },
      { slug:"merger", word:"merger", pos:"noun", def:"the joining of two companies into one",
        sentences:[
          "For months, rumors had circulated that the two logistics firms were discussing a deal.",
          "Staff on both sides worried about job security and clashing company cultures.",
          "When the merger was finally announced in March, it created the largest delivery network in the region.",
          "Customers barely noticed the change, but employees spent the next year adjusting to new systems and reporting lines.",
          "Analysts later called it one of the smoothest deals of the decade."
        ], mark:2,
        prompts:[
          "Write a sentence using merger to describe two organizations, teams, or ideas combining into one.",
          "Write a sentence using merger about a merger you have read about or heard of in the news."
        ]
      },
      { slug:"revenue", word:"revenue", pos:"noun", def:"income that a business receives from its normal activities",
        sentences:[
          "The café had built a loyal following since opening three years earlier.",
          "Its revenue grew steadily each quarter, helped by a small loyalty programme and a menu that changed with the seasons.",
          "The owner reinvested most of the profit into a second location rather than taking a salary increase.",
          "By the time the second branch opened, the original café was already covering both rents.",
          "Staff joked that the loyalty cards had built the business more than any advertisement had."
        ], mark:1,
        prompts:[
          "Write a sentence using revenue to describe how a business, school, or organization earns money.",
          "Write a sentence using revenue comparing two different time periods (for example, this year and last year)."
        ]
      },
      { slug:"feasible", word:"feasible", pos:"adjective", def:"possible to do easily or practically",
        sentences:[
          "The design team proposed an ambitious plan: deliver orders within one hour anywhere in the city.",
          "Engineers spent two weeks mapping routes, warehouse locations, and staffing needs.",
          "They concluded that the plan was feasible only in the three densest districts, not citywide.",
          "Rather than scrap the idea, management launched it as a pilot in those districts first.",
          "Within six months, the service had expanded to two more areas using lessons from the pilot."
        ], mark:2,
        prompts:[
          "Write a sentence using feasible about a plan or idea you think could realistically work.",
          "Write a sentence using feasible about something you believe is NOT realistic, using 'not feasible'."
        ]
      },
      { slug:"entrepreneur", word:"entrepreneur", pos:"noun", def:"a person who starts and runs a business, taking on financial risk",
        sentences:[
          "Before she turned twenty-five, Mai had already closed one business and started another.",
          "As an entrepreneur, she treated the first failure as a lesson rather than an ending, studying exactly where the costs had gone wrong.",
          "Her second venture, a small chain of refill shops for household products, broke even within its first year.",
          "She now mentors university students who want to start their own companies.",
          "Her advice is always the same: test the idea with real customers before spending heavily on it."
        ], mark:1,
        prompts:[
          "Write a sentence using entrepreneur to describe someone you know, admire, or have read about.",
          "Write a sentence using entrepreneur about the qualities you think a successful one needs."
        ]
      }
    ]
  },
  {
    id:"u3", number:3, theme:"Education",
    words:[
      { slug:"curriculum", word:"curriculum", pos:"noun", def:"the subjects and content taught in a course or school",
        sentences:[
          "Parents at the school meeting had one main complaint: students were graduating without basic digital skills.",
          "Teachers agreed but pointed out that the timetable was already full.",
          "After months of debate, the school revised its curriculum to include a compulsory computing module from age twelve.",
          "Some older teachers needed extra training to deliver it confidently.",
          "Two years later, the change was considered one of the most successful in the school's recent history."
        ], mark:2,
        prompts:[
          "Write a sentence using curriculum about a subject you think should be added to or removed from school programmes.",
          "Write a sentence using curriculum comparing the curriculum of two different schools, countries, or time periods."
        ]
      },
      { slug:"literacy", word:"literacy", pos:"noun", def:"the ability to read and write",
        sentences:[
          "The village had no secondary school until a decade ago, and most adults over forty had never learned to read.",
          "A government literacy programme sent volunteer teachers to run evening classes twice a week.",
          "Attendance was low at first, since many adults felt embarrassed to be learning alongside teenagers.",
          "A local radio drama that featured an adult literacy class helped change that attitude within a year.",
          "By the programme's end, over three hundred adults could read a newspaper for the first time."
        ], mark:1,
        prompts:[
          "Write a sentence using literacy about reading or writing skills in your own country or community.",
          "Write a sentence using literacy with a different meaning, such as 'digital literacy' or 'financial literacy'."
        ]
      },
      { slug:"scholarship", word:"scholarship", pos:"noun", def:"money given to a student to help pay for their education, usually because of ability",
        sentences:[
          "Minh had always wanted to study engineering abroad, but his family could not afford international tuition fees.",
          "He spent his final year of school preparing test scores and writing application essays late into the night.",
          "A full scholarship from a partner university finally covered both tuition and living costs.",
          "His younger sister now keeps his acceptance letter pinned above her desk as motivation.",
          "Minh says the hardest part was not the exams, but believing he had a real chance."
        ], mark:2,
        prompts:[
          "Write a sentence using scholarship about a scholarship you know of, have applied for, or would like to receive.",
          "Write a sentence using scholarship about what a scholarship usually requires from a student (grades, an essay, an interview, etc.)."
        ]
      },
      { slug:"mentor", word:"mentor", pos:"noun / verb", def:"a more experienced person who advises and guides someone less experienced; to guide someone this way",
        sentences:[
          "In her first month as a junior nurse, Lan made a medication error that frightened her badly.",
          "Rather than report it quietly, her supervisor chose to mentor her through the following weeks instead of simply reprimanding her.",
          "They reviewed every shift together until Lan's confidence returned.",
          "Years later, Lan became known on the ward for doing the same with new graduates.",
          "She says she still remembers exactly how it felt to be given a second chance."
        ], mark:1,
        prompts:[
          "Write a sentence using mentor about someone who has guided or mentored you.",
          "Write a sentence using mentor about mentoring someone else, even informally."
        ]
      },
      { slug:"aptitude", word:"aptitude", pos:"noun", def:"a natural ability or talent for doing something",
        sentences:[
          "As a child, Duc disliked most school subjects except mathematics, which came to him with almost no effort.",
          "His teachers noticed early that solving problems felt less like work to him than it did to his classmates.",
          "A school counsellor eventually described his aptitude for numbers as rare enough to build a career around.",
          "He went on to study actuarial science, a field few of his classmates had even heard of.",
          "Duc still says he was lucky that someone noticed before he had decided he simply disliked school."
        ], mark:2,
        prompts:[
          "Write a sentence using aptitude about something you have a natural aptitude for.",
          "Write a sentence using aptitude about how an aptitude is different from a skill someone has worked hard to learn."
        ]
      }
    ]
  },
  {
    id:"u12", number:12, theme:"Environment",
    words:[
      { slug:"sustainable", word:"sustainable", pos:"adjective", def:"able to continue over time without damaging resources or causing harm",
        sentences:[
          "The fishing village had depended on the same bay for three generations, but catches had been falling for years.",
          "Elders remembered boats returning full within a few hours; now crews stayed out until dark.",
          "A cooperative of local fishers agreed on new, more sustainable limits, resting certain areas of the bay each season.",
          "The first year was financially difficult, with smaller catches sold at higher prices to cover the gap.",
          "By the third year, fish stocks had visibly recovered, and the limits became permanent."
        ], mark:2,
        prompts:[
          "Write a sentence using sustainable about a sustainable practice in daily life, business, or farming.",
          "Write a sentence using sustainable about something you think is NOT sustainable in its current form."
        ]
      },
      { slug:"emission", word:"emission", pos:"noun", def:"something, especially gas, that is released into the air",
        sentences:[
          "The city had some of the worst air quality readings in the region every winter.",
          "Officials traced a large share of the emission problem to older diesel buses running outdated engines.",
          "Replacing the entire fleet at once was impossible, so the city prioritized the routes passing closest to schools and hospitals first.",
          "Within two years, those routes showed a measurable drop in particulate readings.",
          "The remaining buses are now scheduled for replacement over the following five years."
        ], mark:1,
        prompts:[
          "Write a sentence using emission about a source of emissions you are aware of (traffic, factories, farming, etc.).",
          "Write a sentence using emission about a way to reduce emissions."
        ]
      },
      { slug:"deplete", word:"deplete", pos:"verb", def:"to reduce the amount of something, especially a resource, until little remains",
        sentences:[
          "The aquifer beneath the farming region had supplied free irrigation water for decades, so few farmers monitored how much they drew from it.",
          "Wells that once reached water at twenty metres now needed to go twice as deep.",
          "Officials eventually confirmed what hydrologists had warned for years: unregulated pumping had begun to deplete the aquifer faster than rainfall could refill it.",
          "A rationing system was introduced, unevenly welcomed by farmers who had never needed one before.",
          "Water levels have since stabilized, though they remain far below where they stood a generation ago."
        ], mark:2,
        prompts:[
          "Write a sentence using deplete about a resource (water, energy, savings, patience, etc.) that can be depleted.",
          "Write a sentence using deplete describing what happens after something is depleted."
        ]
      },
      { slug:"renewable", word:"renewable", pos:"adjective", def:"describing a resource or energy source that is naturally replenished and does not run out",
        sentences:[
          "The island had relied entirely on imported diesel for electricity, shipped in weekly at high cost.",
          "A pilot project installed a modest field of solar panels and a single wind turbine to test renewable alternatives.",
          "Within its first year, the project covered nearly a third of the island's daytime electricity needs.",
          "Diesel shipments were reduced but not eliminated, since the system still needed backup power on cloudy, windless days.",
          "Plans are now underway to add battery storage so less diesel is needed after sunset."
        ], mark:1,
        prompts:[
          "Write a sentence using renewable about a renewable energy source you know of.",
          "Write a sentence comparing a renewable resource with a non-renewable one."
        ]
      },
      { slug:"biodiversity", word:"biodiversity", pos:"noun", def:"the variety of plant and animal life in a particular habitat or in the world",
        sentences:[
          "The wetland had long been dismissed by developers as empty, unused land ideal for building.",
          "A university survey team spent one rainy season cataloguing what actually lived there before any permits were approved.",
          "Their report documented a level of biodiversity that surprised even local officials, including three bird species not previously recorded in the region.",
          "The development was redesigned around a protected core area rather than cancelled outright.",
          "Local schools now run a yearly field trip to the same wetland as part of their science curriculum."
        ], mark:2,
        prompts:[
          "Write a sentence using biodiversity about a place with high or low biodiversity that you know of.",
          "Write a sentence using biodiversity about why biodiversity matters, in your own words."
        ]
      }
    ]
  }
];

export const CLASS_OPTIONS = [
  "IELTS Foundation – Mon/Wed",
  "IELTS Intermediate – Tue/Thu",
  "IELTS Advanced – Weekend",
  "Business English Club"
];

/** @typedef {{slug: string, title: string, type: string, audioUrl: string, prompt: string, options?: string[]}} ListeningExercise An exercise whose audioUrl points to an audio file or a single YouTube video. */

/** @type {ListeningExercise[]} */
export const LISTENING_EXERCISES = [
  {
    slug: "business-01-choice", title: "Business vocabulary: listen and choose", type: "multiple-choice",
    audioUrl: "./audio/listening/business-01.wav",
    prompt: "Which word completes the sentence you heard? The company made a ___ last year.",
    options: ["profit", "profile", "product", "payment"]
  },
  {
    slug: "business-02-dictation", title: "Business vocabulary: dictation", type: "dictation",
    audioUrl: "./audio/listening/business-02.wav",
    prompt: "Write the sentence you hear. Capitalisation and punctuation do not affect your score."
  },
  {
    slug: "business-03-writing", title: "Business vocabulary: listen and write", type: "writing",
    audioUrl: "./audio/listening/business-03.wav",
    prompt: "Listen to the word. Then write a sentence using it in a business context."
  }
];

export function findUnit(unitId){
  for (var i=0;i<UNITS.length;i++){ if (UNITS[i].id===unitId) return UNITS[i]; }
  return null;
}
export function findWord(wordId){
  for (var i=0;i<UNITS.length;i++){
    var u = UNITS[i];
    for (var j=0;j<u.words.length;j++){
      if (u.id+"-"+u.words[j].slug === wordId) return { unit:u, word:u.words[j] };
    }
  }
  return null;
}
