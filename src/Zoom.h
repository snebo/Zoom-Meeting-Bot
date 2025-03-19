#ifndef MEETING_SDK_LINUX_SAMPLE_ZOOM_H
#define MEETING_SDK_LINUX_SAMPLE_ZOOM_H

#include <iostream>
#include <chrono>
#include <string>
#include <sstream>
#include <memory>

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

class Zoom : public Singleton<Zoom>, public ZOOMSDK::IMeetingRecordingCtrlEvent
{
    friend class Singleton<Zoom>;

    Config m_config;
    string m_jwt;
    time_point m_iat;
    time_point m_exp;

    IMeetingService *m_meetingService = nullptr;
    IMeetingParticipantsController *m_participantsCtl = nullptr;
    ISettingService *m_settingService = nullptr;
    IAuthService *m_authService = nullptr;

    IZoomSDKRenderer *m_videoHelper = nullptr;
    ZoomSDKRendererDelegate *m_renderDelegate = nullptr;

    IZoomSDKAudioRawDataHelper *m_audioHelper = nullptr;
    ZoomSDKAudioRawDataDelegate *m_audioSource = nullptr;

    ZoomSDKVideoSource *m_videoSource = nullptr;


    // support import of imeetingrecorder
     void onRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onCloudRecordingStatus(ZOOMSDK::RecordingStatus status) override;
    void onRecordPrivilegeChanged(bool bCanRec) override;
    void onLocalRecordingPrivilegeRequestStatus(ZOOMSDK::RequestLocalRecordingStatus status) override;
    void onRequestCloudRecordingResponse(ZOOMSDK::RequestStartCloudRecordingStatus status) override;
    void onLocalRecordingPrivilegeRequested(ZOOMSDK::IRequestLocalRecordingPrivilegeHandler* handler) override;
    void onStartCloudRecordingRequested(ZOOMSDK::IRequestStartCloudRecordingHandler* handler) override;
    void onCloudRecordingStorageFull(time_t gracePeriodDate) override;
    void onEnableAndStartSmartRecordingRequested(ZOOMSDK::IRequestEnableAndStartSmartRecordingHandler* handler) override;
    void onSmartRecordingEnableActionCallback(ZOOMSDK::ISmartRecordingEnableActionHandler* handler) override;
    void onTranscodingStatusChanged(ZOOMSDK::TranscodingStatus status, const zchar_t* path) override;

    SDKError createServices();
    void generateJWT(const string &key, const string &secret);
    void makeBotCoHost(unsigned int botId);

    function<void()> onAuth = [&]()
    {
        if (!m_meetingService) return;
        auto e = isMeetingStart() ? start() : join();
        string action = isMeetingStart() ? "start" : "join";

        if (hasError(e, action + " a meeting"))
            exit(e);
    };

    function<void()> onJoin = [&]()
    {
        if (!m_meetingService) {
            Log::error("Meeting service not initialized in onJoin");
            return;
        }

        auto *reminderController = m_meetingService->GetMeetingReminderController();
        if (reminderController)
            reminderController->SetEvent(new MeetingReminderEvent());

        if (m_config.useRawRecording())
        {
            auto recordingCtrl = m_meetingService->GetMeetingRecordingController();
            if (recordingCtrl)
            {
                auto recordingEvent = make_unique<MeetingRecordingCtrlEvent>([&](bool canRec)
                {
                    if (canRec)
                        startRawRecording();
                    else
                        stopRawRecording();
                });
                recordingCtrl->SetEvent(recordingEvent.get());
                startRawRecording();
            }
        }

        m_participantsCtl = m_meetingService->GetMeetingParticipantsController();
        if (!m_participantsCtl)
        {
            cerr << "Failed to get participants controller." << endl;
            return;
        }

        IList<unsigned int> *participantsList = m_participantsCtl->GetParticipantsList();
        if (!participantsList)
        {
            cerr << "Failed to retrieve participants list." << endl;
            return;
        }

        cout << "Total participants: " << participantsList->GetCount() << endl;
        unsigned int botId = 0;
        string botName = m_config.displayName();

        for (int i = 0; i < participantsList->GetCount(); ++i)
        {
            unsigned int participantId = participantsList->GetItem(i);
            IUserInfo *userInfo = m_participantsCtl->GetUserByUserID(participantId);
            
            if (!userInfo)
            {
                cerr << "Failed to get user info for participant " << participantId << endl;
                continue;
            }

            string username = userInfo->GetUserName();

            if (username == botName)
            {
                cout << "Bot found." << endl;
                botId = participantId;
            }else{
                cout << "Participant ID: " << participantId << endl;
                cout << "Participant name: " << username << endl;
            }


            if (userInfo->IsHost())
            {
                if (botId){
                    makeBotCoHost(botId); // elevate the bot if a host is found
                }
                
                cout << "Recording request sent to host." << endl;
                auto recordingCtrl = m_meetingService->GetMeetingRecordingController();
                // if (recordingCtrl)
                // {
                //     recordingCtrl->SetEvent(this);
                //     ZOOMSDK::SDKError err = recordingCtrl->RequestLocalRecordingPrivilege();
                //     if (err != SDKERR_SUCCESS)
                //     {
                //         cerr << "Failed to request local recording privilege., error: " << err << endl;
                //     }
                // }
                if (recordingCtrl) {
                    // Set this class as the event handler (since it implements IMeetingRecordingCtrlEvent)
                    recordingCtrl->SetEvent(this);
                    
                    // Try to start recording if we already have permission
                    if (recordingCtrl->CanStartRawRecording() == SDKERR_SUCCESS) {
                        startRawRecording();
                    } else {
                        // Request permission
                        recordingCtrl->RequestLocalRecordingPrivilege();
                    }
                }
            }
        }
    };

public:
    Zoom() = default;
    virtual ~Zoom() {};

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
