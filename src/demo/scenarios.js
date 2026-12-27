// Made-up meetings. `at` is seconds after the bot is sent in.
export const SCENARIOS = [
    {
        id: 'standup',
        title: 'Weekly product stand-up',
        description: 'Three people plan the week before a release.',
        endsAt: 20,
        joins: [
            { at: 3, id: 16778240, name: 'Ada Okafor' },
            { at: 5, id: 16778241, name: 'Tunde Bello' },
            { at: 11, id: 16778242, name: 'Mei Lin' },
        ],
        transcript: [
            ['Ada Okafor', 'Morning. The release is Thursday, so let us check what is still open.'],
            ['Tunde Bello', 'Payments are done. I am still fixing the retry on failed webhooks.'],
            ['Mei Lin', 'Sorry I am late. The new sign-up screen is ready for review.'],
            ['Ada Okafor', 'Good. Tunde, can the webhook fix be in by Wednesday noon?'],
            ['Tunde Bello', 'Yes. I will open the pull request today.'],
            ['Mei Lin', 'I will review it, and Tunde can look at my screen in return.'],
        ],
    },
    {
        id: 'onboarding',
        title: 'Client onboarding call',
        description: 'A new customer asks how their data is imported.',
        endsAt: 18,
        joins: [
            { at: 3, id: 16778250, name: 'Grace Eze' },
            { at: 7, id: 16778251, name: 'Daniel Mensah' },
        ],
        transcript: [
            ['Grace Eze', 'Welcome. Today we will get your team set up and import your records.'],
            ['Daniel Mensah', 'We have about four thousand customers in a spreadsheet.'],
            ['Grace Eze', 'That is fine. Send it as a CSV and we will run a test import first.'],
            ['Daniel Mensah', 'Can we check the result before it goes live?'],
            ['Grace Eze', 'Yes. Nothing is published until you approve the test.'],
        ],
    },
    {
        id: 'study',
        title: 'Database study group',
        description: 'Students go over indexes the night before a test.',
        endsAt: 22,
        joins: [
            { at: 2, id: 16778260, name: 'Ifeoma' },
            { at: 4, id: 16778261, name: 'Carlos' },
            { at: 6, id: 16778262, name: 'Priya' },
            { at: 14, id: 16778263, name: 'Sam' },
        ],
        transcript: [
            ['Ifeoma', 'Question one: when does an index make a query slower?'],
            ['Carlos', 'Reads rarely get slower. Writes do, because the index has to be updated too.'],
            ['Priya', 'And the planner can skip it if most rows match anyway.'],
            ['Sam', 'So an index on a true or false column often does nothing.'],
            ['Ifeoma', 'Right. A partial index can help if one value is rare.'],
        ],
    },
];
