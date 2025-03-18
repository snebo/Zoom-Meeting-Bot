#ifndef MEETING_SDK_LINUX_SAMPLE_ZOOM_H
#define MEETING_SDK_LINUX_SAMPLE_ZOOM_H

#include <iostream>
#include <chrono>
#include <string>
#include <sstream>

#include <jwt-cpp/jwt.h>

#include "Config.h"
#include "util/Singleton.h"
#include "util/Log.h"

#include "zoom_sdk.h"
#include "rawdata/zoom_rawdata_api.h"
#include "rawdata/rawdata_renderer_interface.h"

#include "meeting_service_components/meeting_audio_interface.h"
#include "meeting_service_components/meeting_participants_ctrl_interface.h"
#include "meeting_service_components/meeting_video_interface.h"
#include "setting_service_interface.h"

#include "events/AuthServiceEvent.h"
#include "events/MeetingServiceEvent.h"
#include "events/MeetingReminderEvent.h"
#include "events/MeetingRecordingCtrlEvent.h"

#include "raw_record/ZoomSDKRendererDelegate.h"
#include "raw_record/ZoomSDKAudioRawDataDelegate.h"

#include "raw_send/ZoomSDKVideoSource.h"

using namespace std;
using namespace jwt;
using namespace ZOOMSDK;

typedef chrono::time_point<chrono::system_clock> time_point;

class Zoom : public Singleton<Zoom>, public IMeetingRecordingCtrlEvent
{

    friend class Singleton<Zoom>;

    Config m_config;

    string m_jwt;

    time_point m_iat;
    time_point m_exp;

    IMeetingService *m_meetingService;
    IMeetingParticipantsController *m_participantsCtl;
    ISettingService *m_settingService;
    IAuthService *m_authService;

    IZoomSDKRenderer *m_videoHelper;
    ZoomSDKRendererDelegate *m_renderDelegate;

    IZoomSDKAudioRawDataHelper *m_audioHelper;
    ZoomSDKAudioRawDataDelegate *m_audioSource;

    ZoomSDKVideoSource *m_videoSource;
    
    // get the I meeting controller
    // IMeetingRecordingController *retctrl;

    SDKError createServices();
    void generateJWT(const string &key, const string &secret);
    void makeBotCoHost(unsigned int botId);

    /**
     * Callback fired when the SDK authenticates the credentials
     */
    function<void()> onAuth = [&]()
    {
        auto e = isMeetingStart() ? start() : join();
        string action = isMeetingStart() ? "start" : "join";

        if (hasError(e, action + " a meeting"))
            exit(e);
    };

    /**
     * Callback fires when the bot joins the meeting
     */
    function<void()> onJoin = [&]()
    {
        // Get the meeting reminder controller
        auto *reminderController = m_meetingService->GetMeetingReminderController();
        reminderController->SetEvent(new MeetingReminderEvent());

        // Check if raw recording is enabled in the configuration
        if (m_config.useRawRecording())
        {
            // Get the meeting recording controller
            auto recordingCtrl = m_meetingService->GetMeetingRecordingController();

            // Define a callback for when the recording privilege changes
            function<void(bool)> onRecordingPrivilegeChanged = [&](bool canRec)
            {
                if (canRec)
                    startRawRecording(); // Start recording if permission is granted
                else
                    stopRawRecording(); // Stop recording if permission is revoked
            };

            // Create a recording event and set the callback
            auto recordingEvent = new MeetingRecordingCtrlEvent(onRecordingPrivilegeChanged);
            recordingCtrl->SetEvent(recordingEvent);

            // Start raw recording immediately
            startRawRecording();
        }

        // Retrieve the participants after joining the meeting
        m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
        if (m_participantsCtl)
        {
            // Get a list of the participants
            IList<unsigned int> *participantsList = m_participantsCtl->GetParticipantsList();
            if (participantsList)
            {
                std::cout << "Retrieved participants list." << std::endl;
                int count = participantsList->GetCount();
                std::cout << "Total participants: " << count << std::endl;
                unsigned int botId= 0;

                // Iterate through them
                for (int i = 0; i < count; ++i)
                { // Start from 0
                    unsigned int participantId = participantsList->GetItem(i);
                    std::cout << "Participant ID: " << participantId << std::endl;

                    // get user info by user id
                    IUserInfo *userInfo = m_participantsCtl->GetUserByUserID(participantId);
                    if (userInfo && userInfo->IsHost()){
                        // print out the user name too
                        std::string username = userInfo->GetUserName();
                        std::cout << "Participant name: "<< username << std::endl;
                        std::cout << "Recordign request sent to host" << std::endl;

                        //manually trigger the recording again
                        auto recordingCtrl = m_meetingService->GetMeetingRecordingController();
                        if(recordingCtrl){
                            recordingCtrl->SetEvent(this); // sets the zoom class as an event listener
                            SDKError err = recordingCtrl->RequestLocalRecordingPrivilege();
                            if(err != SDKERR_SUCCESS){
                                std::cerr<<"Failed to request local recording priviledge" << std::endl;
                            }else{
                                std::cout<<"Requested local recording priviledge" << std::endl;
                            }
                        }

                    }else if (userInfo)
                    {
                        // get the user name
                        std::string username = userInfo->GetUserName();
                        std::cout << "Participant name: " << username << std::endl;

                        // check if the participant is the bot
                        if(username == m_config.displayName()){
                            std::cout << "Bot found" << std::endl;
                            botId = participantId;
                        }
                    }
                    else
                    {
                        std::cerr << "failed to get user info for participant" << participantId << std::endl;
                    }
                }
                if(botId){
                    std::cout << "Bot ID: " << botId << std::endl;
                    makeBotCoHost(botId); // call to make bot co-host
                }
            }
            else
            {
                std::cerr << "Failed to retrieve participants list." << std::endl;
            }
        }
        if(botId){

        }
        else
        {
            std::cerr << "Failed to get participants controller." << std::endl;
        }
    };

public:
    Zoom() {};
    void onRecordingPrivilegeChanged(bool canRecord) override{
        if(canRecord){
            std::cout<<"Recording permission granted" << std::endl;
            startRawRecording();
        }else{
            std::cout<<"Recording permission denied" << std::endl;
            stopRawRecording();
        }
    };
    SDKError init();
    SDKError auth();
    SDKError config(int ac, char **av);

    SDKError join();
    SDKError start();
    SDKError leave();

    SDKError clean();

    SDKError startRawRecording();
    SDKError stopRawRecording();

    bool isMeetingStart();

    static bool hasError(SDKError e, const string &action = "");
};

#endif // MEETING_SDK_LINUX_SAMPLE_ZOOM_H
