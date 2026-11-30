(function () {
  const L = (window.Loops = window.Loops || {});
  L.examples = [
    {
      id: 'credibility',
      name: 'The credibility loop',
      text: `title The credibility loop
# A lab's credibility pulls in work, and finished work adds to credibility.
# From "What a Lab Is For" (R&D series, Part 1).
time 0 to 72 step 0.25 unit months

stock Credibility = 10
stock Active_projects = 2

flow recognition: -> Credibility = completions * credit_per_project
flow forgetting: Credibility -> = Credibility / memory
flow starts: -> Active_projects = Inbound_requests * selectivity * room
flow completions: Active_projects -> = Active_projects / project_length

# people hear about the lab from others, after a delay
Inbound_requests = smooth(Credibility * pull, word_of_mouth_delay)
room = max(0, 1 - Active_projects / capacity)

const credit_per_project = 6 in 0 to 12
const memory = 18 in 6 to 60
const pull = 0.2 in 0 to 0.4
const word_of_mouth_delay = 6 in 1 to 18
const selectivity = 0.6 in 0.1 to 1
const project_length = 9 in 3 to 18
const capacity = 8 in 4 to 20

plot Credibility, Active_projects
hide credit_per_project, memory, pull, word_of_mouth_delay, selectivity, project_length

loop "Credibility pulls work": Credibility, Inbound_requests, Active_projects
loop "Capacity fills up": Active_projects, room
loop "Reputations fade": Credibility, forgetting

# Layout
at Credibility 200 230
at Active_projects 560 230
at recognition 200 375
at forgetting 70 230
at starts 560 85
at completions 560 375
at Inbound_requests 380 120
at room 760 150
at capacity 850 70
at R1 385 270
at B1 655 175
at B2 115 140
`,
    },
    {
      id: 'word-of-mouth',
      name: 'Word of mouth',
      text: `title Word of mouth
# Bass diffusion: adopters recruit adopters until the market runs out.
time 0 to 30 step 0.1 unit months

stock Potential_adopters = 990
stock Adopters = 10

flow adoption: Potential_adopters -> Adopters = from_advertising + from_word_of_mouth
from_advertising = advertising * Potential_adopters
from_word_of_mouth = contact_rate * Adopters * Potential_adopters / market_size

const market_size = 1000
const advertising = 0.01 in 0 to 0.05
const contact_rate = 0.6 in 0 to 1.5

hide market_size
loop "Word of mouth": Adopters, from_word_of_mouth
loop "Market saturation": Potential_adopters, from_word_of_mouth
loop "Advertising runs dry": Potential_adopters, from_advertising

# Layout
at Potential_adopters 150 220
at Adopters 620 220
at adoption 385 220
at from_advertising 300 85
at from_word_of_mouth 470 385
at advertising 300 10
at contact_rate 660 430
at R1 528 268
at B1 318 266
at B2 235 160
`,
    },
    {
      id: 'supply-line',
      name: 'Ordering through a supply line',
      text: `title Ordering through a supply line
# One stage of the beer game. Demand steps up in week 5.
# Lower the supply line weight to watch the orders overshoot.
time 0 to 60 step 0.125 unit weeks

stock Supply_line = 8
stock Inventory = 12

flow orders: -> Supply_line = max(0, Expected_demand + inventory_gap / adjustment_time + supply_line_weight * supply_gap / adjustment_time)
flow arrivals: Supply_line -> Inventory = Supply_line / lead_time
flow shipments: Inventory -> = Customer_demand

Customer_demand = 4 + step(4, 5)
Expected_demand = smooth(Customer_demand, 4)
inventory_gap = target_inventory - Inventory
supply_gap = Expected_demand * lead_time - Supply_line

const target_inventory = 12
const adjustment_time = 3 in 1 to 10
const supply_line_weight = 0.3 in 0 to 1
const lead_time = 2 in 1 to 6

plot Inventory, Supply_line, orders
hide target_inventory, adjustment_time, supply_line_weight

loop "Correct the inventory": Inventory, inventory_gap
loop "Count what's on order": Supply_line, supply_gap

# Layout
at orders 130 230
at Supply_line 330 230
at arrivals 495 230
at Inventory 660 230
at shipments 830 230
at Customer_demand 830 75
at Expected_demand 575 75
at supply_gap 300 95
at lead_time 460 135
at inventory_gap 500 385
at B1 420 315
at B2 215 168
`,
    },
  ];

  L.blank = `title Untitled system
# Each line declares one thing. Names use letters, digits and _ (shown as spaces).
time 0 to 50 step 0.25 unit years

stock Population = 100
flow births: -> Population = Population * birth_rate
flow deaths: Population -> = Population / lifetime

const birth_rate = 0.03 in 0 to 0.1
const lifetime = 40 in 10 to 80
`;

  L.reference = `MODEL LANGUAGE (one declaration per line; # starts a comment)
title <text>
time <start> to <end> step <dt> unit <word>
stock <Name> = <initial value>
flow <name>: <From> -> <To> = <rate>      leave a side empty for a cloud:  flow f: -> S = …   flow g: S -> = …
<name> = <expression>                      an auxiliary variable
const <name> = <number> in <low> to <high> a constant; "in … to …" adds a slider
plot <A>, <B>                              what the chart shows (default: all stocks)
loop "<label>": <A>, <B>, …                names the shortest feedback loop through those variables
hide <a>, <b>   or   hide constants        keeps variables out of the diagram
at <Name or loop id> <x> <y>               diagram position (written for you when you drag)
curve <A> -> <B> <bend>                    bend of one link, e.g. 0.3 or -0.3

Expressions: + - * / ^, comparisons, and, or, not, time, dt
Functions: min, max, abs, exp, ln, sqrt, clamp(x, lo, hi), if(c, a, b),
  step(height, start), pulse(height, start, width), ramp(slope, start),
  smooth(input, delay_time) — a first-order delay, drawn with a delay mark
Names: letters, digits and underscores; underscores show as spaces. Division by zero gives 0.
Polarity (+/−) of each link and the loop types (R reinforcing, B balancing) are worked out from the equations.`;
})();
