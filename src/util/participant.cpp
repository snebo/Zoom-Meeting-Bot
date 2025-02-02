#include <iostream>
#include "meeting_sdk.h"

// Function to get the list of participants
void GetParticipants(IMeetingService* meetingService) {
    // Get the meeting participants controller
    IMeetingParticipantsController* participantCtl = meetingService->GetMeetingParticipantsController();
    
    // Check if the controller is valid
    if (participantCtl) {
        // Get the list of participants
        IParticipantsList* participantsList = participantCtl->GetParticipantsList();
        
        // Check if the participants list is valid
        if (participantsList) {
            int participantCount = participantsList->GetCount();
            std::cout << "Total Participants: " << participantCount << std::endl;

            // Iterate through the participants
            for (int i = 0; i < participantCount; ++i) {
                IUserInfo* userInfo = participantsList->GetItem(i);
                if (userInfo) {
                    // Get the participant's ID and name
                    uint64_t userId = userInfo->GetUserID();
                    std::string userName = userInfo->GetUserName();
                    
                    // Print the participant's information
                    std::cout << "Participant ID: " << userId << ", Name: " << userName << std::endl;
                }
            }
        } else {
            std::cerr << "Failed to retrieve participants list." << std::endl;
        }
    } else {
        std::cerr << "Failed to get participants controller." << std::endl;
    }
}